// The retail storefront's own entry points.
//
// Everything a shopper can reach lives here rather than in functions.ts, because
// the audience is different in the way that matters: these are called by the
// Channel API on behalf of someone who is not a member of the company, so each
// one carries its own site scoping and none of them is reachable through the
// generic function transport.
//
// Checkout composes Sale's commands in one transaction rather than restating
// them. A price is never accepted from the caller — it is read from the
// pricelist the store settings name, by the same code a salesperson's quotation
// goes through.

import { randomBytes, randomUUID } from 'node:crypto'
import { VARIANT_PRICE_EFFECTS, variantSalePrice } from '../product/variant/price.ts'
import { asc, defineFn, deleteFrom, eq, from, inArray } from '@ketvietlab/ketjs'
import type { Ctx, FnSpec, Row } from '@ketvietlab/ketjs'
import { functions as pricingFunctions } from '../pricing/functions.ts'
import { functions as saleFunctions } from '../sale/functions/index.ts'
import { canManageStructure } from '../website/access.ts'
import { evaluate } from '../loyalty/engine.ts'
import type { OrderSnapshot } from '../loyalty/types.ts'
import { functions as loyaltySaleFunctions } from '../loyalty_sale/functions/index.ts'
import { applyRewardIn } from '../loyalty_sale/functions/rewards.ts'
import { confirmSaleWithLoyaltyIn } from '../loyalty_sale/order-lifecycle.ts'
import { cartOf, cartTotal, decimal, digest, page, retailSite } from './functions.ts'
import { orderNotes } from './order-notes.ts'
import { WARD_COUNTRY, currentCatalogId, searchWards, wardEffects, wardOf, wardView } from './wards.ts'

const MAX_CART_LINES = 100
const MAX_LINE_QUANTITY = 10_000n
const CART_DAYS = 7
const ORDER_POLICIES = ['quotation', 'confirm'] as const

type Issue = { field: string; code: string; messageKey: string; params?: Record<string, unknown> }

const problem = (field: string, code: string, params?: Record<string, unknown>): Issue => ({
  field,
  code,
  messageKey: `website_retail.error.${code}`,
  ...(params ? { params } : {}),
})
const failure = (...errors: Issue[]) => ({ ok: false as const, errors })

const effectsOf = (...specs: Array<FnSpec | undefined>): string[] => [
  ...new Set(specs.flatMap((spec) => spec?.effects ?? [])),
]

/** Sale answers with plain prose; the channel needs a code it can translate. */
const rejected = (field: string, result: unknown): { ok: false; errors: Issue[] } => {
  const first = (result as { errors?: Array<{ field?: string; message?: string }> })?.errors?.[0]
  return failure(
    problem(first?.field ?? field, 'orderRejected', {
      ...(first?.message ? { detail: first.message } : {}),
    }),
  )
}

const settingsFor = async (ctx: Ctx, siteId: unknown): Promise<Row | null> => {
  const row = (await ctx.db.select('website_retail.StoreSettings', { siteId, active: true }))[0]
  return row ?? null
}

const sellable = async (ctx: Ctx, siteId: unknown, productId: unknown) => {
  const item = (await ctx.db.select('website_retail.CatalogItem', { siteId, productId, active: true }))[0]
  if (!item) return null
  const product = (await ctx.db.select('product.Product', { id: productId }))[0]
  if (product?.active !== true) return null
  const template = (await ctx.db.select('product.Template', { id: product.templateId }))[0]
  if (template?.active !== true || template.saleOk !== true) return null
  return { item, product, template }
}

/**
 * One price, resolved the way the order will resolve it.
 *
 * A storefront that advertises the list price and then bills the pricelist price
 * is a support ticket, so the catalogue asks the same function checkout does.
 */
const priceOf = async (
  ctx: Ctx,
  settings: Row | null,
  product: Row,
  template: Row,
  quantity = '1',
): Promise<string> => {
  if (!settings?.pricelistId) return variantSalePrice(ctx, product, template)
  const priced = (await pricingFunctions.priceFor!.handler(ctx, {
    pricelistId: settings.pricelistId,
    productId: product.id,
    quantity,
    uomId: template.uomId ?? settings.defaultUomId,
  })) as Row
  return priced?.ok === true ? String(priced.price) : variantSalePrice(ctx, product, template)
}

/**
 * Money and quantities leave as strings.
 *
 * A JSON number cannot hold every decimal the ledger can, and a storefront that
 * rounds a total in transit is worse than one that never showed it.
 */
const amount = (value: unknown): string => String(value ?? '0')

const productView = (product: Row, template: Row, price: string, imageId: unknown) => ({
  id: String(product.id),
  templateId: String(template.id),
  name: template.name,
  description: template.description ?? null,
  defaultCode: product.defaultCode ?? null,
  type: template.type,
  price: amount(price),
  listPrice: amount(template.listPrice),
  primaryImage: imageId ? { url: `/files/${encodeURIComponent(String(imageId))}` } : null,
})

const imagesFor = async (ctx: Ctx, products: Row[]): Promise<Map<string, unknown>> => {
  if (!products.length) return new Map()
  const Media = ctx.table('product_media.Media')
  const rows = await ctx.db.all(
    from(Media).where(eq(Media.primary, true)).orderBy(asc(Media.sequence), asc(Media.id)),
  )
  const byProduct = new Map<string, unknown>()
  const templates = new Map<string, unknown>()
  for (const row of rows) {
    if (row.productId != null && !byProduct.has(String(row.productId)))
      byProduct.set(String(row.productId), row.attachmentId)
    if (row.templateId != null && !templates.has(String(row.templateId)))
      templates.set(String(row.templateId), row.attachmentId)
  }
  return new Map(
    products.map((product) => [
      String(product.id),
      byProduct.get(String(product.id)) ?? templates.get(String(product.templateId)) ?? null,
    ]),
  )
}

const linesOf = (ctx: Ctx, cartId: unknown): Promise<Row[]> => {
  const Line = ctx.table('website_retail.CartLine')
  return ctx.db.all(from(Line).where(eq(Line.cartId, cartId)).orderBy(asc(Line.addedAt), asc(Line.id)))
}

const byId = async (ctx: Ctx, model: string, ids: unknown[]): Promise<Map<string, Row>> => {
  const wanted = [...new Set(ids.filter((id) => id != null).map(String))]
  if (!wanted.length) return new Map()
  const T = ctx.table(model)
  const rows = await ctx.db.all(from(T).where(inArray(T.id, wanted)))
  return new Map(rows.map((row) => [String(row.id), row]))
}

/**
 * The cart as a storefront draws it.
 *
 * A line names the variant it holds (`productId` is the product.Product id, the one the catalogue
 * lists) and carries what a cart page shows next to it — code, image, unit, list and current price —
 * so the page never has to look each line up again. Prices are the ones the line was last priced at.
 */
const cartViewOf = async (ctx: Ctx, cart: Row) => {
  const lines = await linesOf(ctx, cart.id)
  const products = await byId(
    ctx,
    'product.Product',
    lines.map((line) => line.productId),
  )
  const templates = await byId(
    ctx,
    'product.Template',
    [...products.values()].map((product) => product.templateId),
  )
  const units = await byId(
    ctx,
    'uom.Unit',
    [...templates.values()].map((template) => template.uomId),
  )
  const images = await imagesFor(ctx, [...products.values()])
  const Item = ctx.table('website_retail.CatalogItem')
  const offered = new Map(
    (
      await ctx.db.all(
        from(Item).where(
          eq(Item.siteId, cart.siteId),
          eq(Item.active, true),
          inArray(
            Item.productId,
            lines.map((line) => String(line.productId)),
          ),
        ),
      )
    ).map((item) => [String(item.productId), item]),
  )
  return {
    id: String(cart.id),
    siteId: String(cart.siteId),
    status: cart.status,
    currency: cart.currency,
    claimed: cart.accountId != null,
    orderId: cart.orderId ?? null,
    orderName: cart.orderName ?? null,
    expiresAt: cart.expiresAt,
    lines: lines.map((line) => {
      const product = products.get(String(line.productId))
      const template = product ? templates.get(String(product.templateId)) : undefined
      const unit = template?.uomId ? units.get(String(template.uomId)) : undefined
      const imageId = images.get(String(line.productId))
      return {
        id: String(line.id),
        productId: String(line.productId),
        templateId: template ? String(template.id) : null,
        name: line.name,
        defaultCode: product?.defaultCode ?? null,
        primaryImage: imageId ? { url: `/files/${encodeURIComponent(String(imageId))}` } : null,
        uom: unit ? { id: String(unit.id), name: unit.name } : null,
        listPrice: template ? amount(template.listPrice) : null,
        quantity: amount(line.quantity),
        unitPrice: amount(line.unitPrice),
        subtotal: amount(cartTotal([line])),
        note: line.note ?? null,
        // A line already in the cart when its variant went off sale or sold out stays visible, marked,
        // and checkout refuses it until the shopper removes it.
        soldOut: offered.get(String(line.productId))?.soldOut === true,
        purchasable:
          product?.active === true &&
          template?.active === true &&
          template?.saleOk === true &&
          offered.has(String(line.productId)) &&
          offered.get(String(line.productId))?.soldOut !== true,
      }
    }),
    total: amount(cartTotal(lines)),
    loyalty: cart.loyaltyRewardId
      ? {
          programId: String(cart.loyaltyProgramId),
          rewardId: String(cart.loyaltyRewardId),
          points: cart.loyaltyPoints == null ? null : amount(cart.loyaltyPoints),
        }
      : null,
  }
}

/** A refusal thrown inside a transaction so that nothing it began is kept. */
class Refused extends Error {
  readonly result: { ok: false; errors: Issue[] }
  constructor(result: { ok: false; errors: Issue[] }) {
    super('refused')
    this.result = result
  }
}
const refusing = async <T>(work: () => Promise<T>): Promise<T | { ok: false; errors: Issue[] }> => {
  try {
    return await work()
  } catch (error) {
    if (error instanceof Refused) return error.result
    throw error
  }
}

const openCartForAccount = async (ctx: Ctx, siteId: unknown, accountId: unknown): Promise<Row | null> => {
  const Cart = ctx.table('website_retail.Cart')
  const rows = await ctx.db.all(
    from(Cart)
      .where(eq(Cart.siteId, siteId), eq(Cart.accountId, accountId), eq(Cart.status, 'open'))
      .orderBy(asc(Cart.updatedAt)),
  )
  const live = rows.filter((row) => new Date(String(row.expiresAt)) > new Date())
  return live.at(-1) ?? null
}

const issueToken = async (ctx: Ctx, cartId: unknown): Promise<string> => {
  const token = randomBytes(24).toString('base64url')
  await ctx.db.update(
    'website_retail.Cart',
    { id: cartId },
    {
      tokenDigest: digest(token),
      expiresAt: new Date(Date.now() + CART_DAYS * 24 * 60 * 60 * 1000).toISOString(),
    },
  )
  return token
}

const quantityText = (units: bigint, scale: number): string => {
  if (!scale) return String(units)
  const padded = String(units).padStart(scale + 1, '0')
  return `${padded.slice(0, -scale)}.${padded.slice(-scale)}`.replace(/\.?0+$/, '') || '0'
}

const cartViewEffects = [
  'read:website_retail.CartLine',
  'read:website_retail.CatalogItem',
  'read:product.Product',
  'read:product.Template',
  'read:product_media.Media',
  'read:uom.Unit',
]
const cartEffects = [
  'read:website_retail.Cart',
  'write:website_retail.Cart',
  'read:website_retail.CartLine',
  'write:website_retail.CartLine',
  ...cartViewEffects,
]
const catalogEffects = [
  'read:website.Site',
  'read:website_retail.StoreSettings',
  'read:website_retail.CatalogItem',
  'read:product.Product',
  'read:product.Template',
]
const lineEffects = [
  ...cartEffects,
  ...catalogEffects,
  'read:pricing.Pricelist',
  'read:pricing.PricelistItem',
  ...VARIANT_PRICE_EFFECTS,
  'read:product.Category',
  'read:product.Cost',
]

const MAX_LINE_NOTE = 500
const RECEIPT_DAYS = 7
const PAYMENT_METHODS = ['cod'] as const

/** Where a cart's own rules refuse a caller: someone else's cart, one already ordered, another site's. */
const openCart = async (ctx: Ctx, args: Row): Promise<Row | null> => {
  const cart = await cartOf(ctx, args.token)
  if (!cart || cart.siteId !== args.siteId || cart.status !== 'open') return null
  if (cart.accountId != null && cart.accountId !== (args.accountId ?? null)) return null
  return cart
}

type LineInput = { productId: unknown; quantity: unknown; note?: unknown }

/**
 * Write one line at an absolute quantity, priced now.
 *
 * Absolute rather than additive because a retry of "add one" adds two, and a storefront retries;
 * a page that adds to what is there sends the sum. A note left out keeps the one the line has, an
 * empty one clears it.
 */
const writeLine = async (
  ctx: Ctx,
  cart: Row,
  settings: Row | null,
  input: LineInput,
): Promise<Issue | null> => {
  const quantity = decimal(input.quantity, 3)
  if (!quantity || quantity.units > MAX_LINE_QUANTITY * 10n ** BigInt(quantity.scale))
    return problem('quantity', 'invalidQuantity')
  let note: string | null | undefined
  if (input.note !== undefined) {
    note = input.note == null ? null : String(input.note).trim() || null
    if (note && note.length > MAX_LINE_NOTE) return problem('note', 'noteTooLong')
  }
  const Line = ctx.table('website_retail.CartLine')
  const existing = await ctx.db.one(
    from(Line).where(eq(Line.cartId, cart.id), eq(Line.productId, input.productId)),
  )
  if (quantity.units === 0n) {
    if (existing) await ctx.db.del(deleteFrom(Line).where(eq(Line.id, existing.id)))
    return null
  }
  const held = await sellable(ctx, cart.siteId, input.productId)
  if (!held) return problem('productId', 'productUnavailable', { productId: input.productId })
  // Staff marked the variant sold out on this site: it stays in the catalogue but cannot be bought.
  if (held.item.soldOut === true)
    return problem('productId', 'productSoldOut', { productId: input.productId })
  const unitPrice = await priceOf(ctx, settings, held.product, held.template, String(input.quantity))
  if (existing) {
    await ctx.db.update(
      'website_retail.CartLine',
      { id: existing.id },
      { quantity: String(input.quantity), unitPrice, ...(note === undefined ? {} : { note }) },
    )
    return null
  }
  if ((await linesOf(ctx, cart.id)).length >= MAX_CART_LINES) return problem('productId', 'cartFull')
  await ctx.db.insert('website_retail.CartLine', {
    id: randomUUID(),
    cartId: cart.id,
    productId: input.productId,
    name: held.template.name,
    quantity: String(input.quantity),
    unitPrice,
    note: note ?? null,
    addedAt: new Date().toISOString(),
  })
  return null
}

const lineInputs = (value: unknown): LineInput[] | null => {
  if (!Array.isArray(value) || value.length > MAX_CART_LINES) return null
  const seen = new Set<string>()
  const lines: LineInput[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null
    const { productId, quantity, note } = item as Record<string, unknown>
    if (typeof productId !== 'string' || !productId || seen.has(productId)) return null
    if (typeof quantity !== 'string' && typeof quantity !== 'number') return null
    if (note !== undefined && note !== null && typeof note !== 'string') return null
    seen.add(productId)
    lines.push({ productId, quantity: String(quantity), ...(note === undefined ? {} : { note }) })
  }
  return lines
}

/** Decimal money text without trailing zeros, the form a loyalty snapshot takes. */
const moneyText = (value: string): string =>
  value.includes('.') ? value.replace(/0+$/u, '').replace(/\.$/u, '') : value

/**
 * The cart as an order loyalty can price before there is an order.
 *
 * Lines carry the cart's prices as both untaxed and total amounts: the storefront prices with the
 * store's pricelist and keeps no tax split. The order at checkout is priced by Sale and its reward
 * is applied again by loyalty_sale against those real amounts, so this answer is a preview.
 */
const cartSnapshot = (cart: Row, lines: Row[], settings: Row | null, partnerId: unknown): OrderSnapshot => ({
  orderType: 'sale',
  orderId: `cart:${String(cart.id)}`,
  partnerId: partnerId == null ? null : String(partnerId),
  currency: String(cart.currency),
  warehouseId: settings?.warehouseId == null ? null : String(settings.warehouseId),
  pricelistId: settings?.pricelistId == null ? null : String(settings.pricelistId),
  date: new Date().toISOString(),
  lines: lines.map((line) => {
    const subtotal = moneyText(cartTotal([line]))
    return {
      id: String(line.id),
      productId: String(line.productId),
      quantity: Number(line.quantity),
      untaxed: subtotal,
      total: subtotal,
      lineKind: 'product' as const,
    }
  }),
})

const walletsOf = async (ctx: Ctx, partnerId: unknown): Promise<Map<string, number>> => {
  const available = new Map<string, number>()
  if (partnerId == null) return available
  for (const wallet of await ctx.db.select('loyalty.Wallet', { partnerId, active: true }))
    available.set(
      String(wallet.programId),
      (available.get(String(wallet.programId)) ?? 0) +
        Math.max(0, Number(wallet.balance ?? 0) - Number(wallet.reserved ?? 0)),
    )
  return available
}

/**
 * The rewards a signed-in shopper can take on this cart, with how many points each may use.
 *
 * A per-point discount may use from its required points up to the fewest of: the points the
 * shopper has, the points that would cover the cart, and the points the reward's own maximum
 * discount allows. Any other reward costs exactly its required points.
 */
const loyaltyOffer = async (ctx: Ctx, cart: Row, settings: Row | null, partnerId: unknown) => {
  const lines = await linesOf(ctx, cart.id)
  if (!lines.length) return { programs: [], total: amount(cartTotal(lines)) }
  const available = await walletsOf(ctx, partnerId)
  const programs = await evaluate(ctx, cartSnapshot(cart, lines, settings, partnerId))
  const rewards = await byId(
    ctx,
    'loyalty.Reward',
    programs.flatMap((program) => program.rewards.map((reward) => reward.rewardId)),
  )
  const total = Number(cartTotal(lines))
  // A membership programme spends points only in whole steps of its minimum redeem step.
  const Config = ctx.table('loyalty.MembershipConfig')
  const programIds = programs.map((program) => String(program.programId))
  const steps = new Map(
    programIds.length
      ? (await ctx.db.all(from(Config).where(inArray(Config.programId, programIds)))).map((config) => [
          String(config.programId),
          Math.max(1, Math.floor(Number(config.minimumRedeemStep ?? 1)) || 1),
        ])
      : [],
  )
  return {
    total: amount(cartTotal(lines)),
    programs: programs
      .filter((program) => program.rewards.length)
      .map((program) => {
        const points = available.get(program.programId) ?? 0
        const step = steps.get(String(program.programId)) ?? 1
        return {
          programId: program.programId,
          programName: program.programName,
          programType: program.programType,
          availablePoints: points,
          rewards: program.rewards.map((quote) => {
            const reward = rewards.get(quote.rewardId)
            const required = Number(quote.requiredPoints ?? reward?.requiredPoints ?? 0)
            const perPoint = reward?.discountMode === 'per_point' ? Number(reward.discount ?? 0) : 0
            const ceiling =
              perPoint > 0
                ? Math.floor(
                    Math.min(
                      total,
                      Number(reward?.discountMaximum ?? 0) > 0 ? Number(reward!.discountMaximum) : total,
                    ) / perPoint,
                  )
                : required
            const maxPoints = perPoint > 0 ? Math.floor(Math.min(points, ceiling) / step) * step : required
            return {
              rewardId: quote.rewardId,
              description: quote.description,
              rewardType: quote.rewardType,
              discountMode: reward?.discountMode ?? null,
              discountPerPoint: perPoint > 0 ? amount(reward!.discount) : null,
              requiredPoints: required,
              maxPoints,
              pointStep: perPoint > 0 ? step : null,
              usable: points >= required && maxPoints >= required,
            }
          }),
        }
      }),
  }
}

type CheckoutInput = {
  customerName: string
  customerPhone: string
  customerEmail: string | null
  address: string
  ward: Awaited<ReturnType<typeof wardOf>>
  receiver: { name: string; phone: string } | null
  deliveryTime: string | null
  paymentMethod: (typeof PAYMENT_METHODS)[number]
  note: string | null
}

const PHONE = /^[+()\d\s.-]{6,50}$/u
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/u
const text = (value: unknown): string | null => {
  const held = value == null ? '' : String(value).trim()
  return held || null
}

/** Everything a checkout says about the shopper and the delivery, checked before anything is written. */
const checkoutInput = async (
  ctx: Ctx,
  args: Row,
): Promise<CheckoutInput | { ok: false; errors: Issue[] }> => {
  const errors: Issue[] = []
  const customerName = text(args.customerName)
  if (!customerName) errors.push(problem('customerName', 'nameRequired'))
  else if (customerName.length > 200) errors.push(problem('customerName', 'invalidName'))
  const customerPhone = text(args.customerPhone)
  if (!customerPhone) errors.push(problem('customerPhone', 'phoneRequired'))
  else if (!PHONE.test(customerPhone)) errors.push(problem('customerPhone', 'invalidPhone'))
  const customerEmail = text(args.customerEmail)
  if (customerEmail && (customerEmail.length > 254 || !EMAIL.test(customerEmail)))
    errors.push(problem('customerEmail', 'invalidEmail'))
  const address = text(args.address)
  if (!address) errors.push(problem('address', 'addressRequired'))
  else if (address.length > 500) errors.push(problem('address', 'addressTooLong'))
  // Where the country's catalogue is installed a ward is required, because a courier needs it.
  const catalog = await currentCatalogId(ctx)
  const ward = args.wardId ? await wardOf(ctx, args.wardId) : null
  if (args.wardId && !ward) errors.push(problem('wardId', 'wardUnavailable'))
  else if (!args.wardId && catalog) errors.push(problem('wardId', 'wardRequired'))
  const receiverName = text(args.receiverName)
  const receiverPhone = text(args.receiverPhone)
  if (receiverName && receiverName.length > 200) errors.push(problem('receiverName', 'invalidName'))
  if (receiverPhone && !PHONE.test(receiverPhone)) errors.push(problem('receiverPhone', 'invalidPhone'))
  const deliveryTime = text(args.deliveryTime)
  if (deliveryTime && deliveryTime.length > 200) errors.push(problem('deliveryTime', 'invalidDeliveryTime'))
  const paymentMethod = text(args.paymentMethod) ?? 'cod'
  if (!(PAYMENT_METHODS as readonly string[]).includes(paymentMethod))
    errors.push(problem('paymentMethod', 'paymentMethodUnavailable'))
  const note = text(args.note)
  if (note && note.length > 5_000) errors.push(problem('note', 'noteTooLong'))
  if (errors.length) return failure(...errors)
  const differs =
    (receiverName && receiverName !== customerName) || (receiverPhone && receiverPhone !== customerPhone)
  return {
    customerName: customerName!,
    customerPhone: customerPhone!,
    customerEmail,
    address: address!,
    ward,
    receiver: differs
      ? { name: receiverName ?? customerName!, phone: receiverPhone ?? customerPhone! }
      : null,
    deliveryTime,
    paymentMethod: paymentMethod as CheckoutInput['paymentMethod'],
    note,
  }
}

/**
 * Who the order is for, and where it goes.
 *
 * A signed-in shopper orders as their own partner; a guest becomes a person partner of their own,
 * named for this order so a replay finds it. The address is a delivery address of that partner and
 * becomes its default delivery address, which is where Delivery reads a shipment's destination.
 */
const orderParty = async (tx: Ctx, orderId: string, args: Row, input: CheckoutInput): Promise<string> => {
  const partnerId = args.partnerId ? String(args.partnerId) : `${orderId}-customer`
  if (!args.partnerId)
    await tx.db.insertIfAbsent('partner.Partner', {
      id: partnerId,
      kind: 'person',
      name: input.customerName,
      parentId: null,
      vat: null,
      ref: null,
      email: input.customerEmail,
      phone: input.customerPhone,
      lang: null,
      active: true,
    })
  const addressId = `${orderId}-delivery`
  await tx.db.insertIfAbsent('partner.Address', {
    id: addressId,
    partnerId,
    use: 'delivery',
    street1: input.address,
    street2: null,
    locality: null,
    postalCode: null,
    countryCode: WARD_COUNTRY,
    countryId: input.ward ? WARD_COUNTRY : null,
    divisionId: input.ward?.id ?? null,
    divisionText: null,
  })
  const Default = tx.table('partner.AddressDefault')
  const held = await tx.db.one(
    from(Default).where(eq(Default.partnerId, partnerId), eq(Default.use, 'delivery')),
  )
  if (held) await tx.db.update('partner.AddressDefault', { id: held.id }, { addressId })
  else
    await tx.db.insert('partner.AddressDefault', {
      id: `${partnerId}:delivery`,
      partnerId,
      use: 'delivery',
      addressId,
    })
  return partnerId
}

const addressLine = (input: {
  address: unknown
  ward: { name: string; provinceName: string | null } | null
}) => [input.address, input.ward?.name, input.ward?.provinceName].filter(Boolean).join(', ')

const orderView = (order: Row) => ({
  id: String(order.id),
  name: order.name,
  /** The number staff see on the order; a storefront reports it as its own order code. */
  orderCode: order.name,
  state: order.state,
  dateOrder: order.dateOrder,
  currency: order.currency,
  amountUntaxed: amount(order.amountUntaxed),
  amountTax: amount(order.amountTax),
  amountTotal: amount(order.amountTotal),
  invoiceStatus: order.invoiceStatus,
})

const orderLines = async (ctx: Ctx, orderId: unknown) =>
  (await ctx.db.select('sale.OrderLine', { orderId })).map((line) => ({
    id: String(line.id),
    productId: line.productId == null ? null : String(line.productId),
    name: line.name,
    quantity: amount(line.productUomQty),
    unitPrice: amount(line.priceUnit),
    discount: amount(line.discount),
    subtotal: amount(line.priceSubtotal),
    quantityDelivered: amount(line.qtyDelivered),
  }))

/** The delivery a web order asked for, from the cart that became it. */
const deliveryOf = async (ctx: Ctx, cart: Row | null | undefined) => {
  if (!cart) return null
  const ward = cart.deliveryWardId ? await wardOf(ctx, cart.deliveryWardId) : null
  return {
    customerName: cart.customerName ?? null,
    customerPhone: cart.customerPhone ?? null,
    customerEmail: cart.customerEmail ?? null,
    address: cart.deliveryStreet ?? null,
    ward: ward ? wardView(ward) : null,
    addressLine: addressLine({ address: cart.deliveryStreet, ward }),
    receiverName: cart.receiverName ?? null,
    receiverPhone: cart.receiverPhone ?? null,
    deliveryTime: cart.deliveryTime ?? null,
    paymentMethod: cart.paymentMethod ?? null,
    note: cart.note ?? null,
  }
}

const loyaltyEffects = [
  'read:loyalty.Program',
  'read:loyalty.Rule',
  'read:loyalty.Reward',
  'read:loyalty.Wallet',
  'read:loyalty.MembershipConfig',
  'read:loyalty.Application',
  ...effectsOf(loyaltySaleFunctions.evaluateOrder),
]

const partyEffects = [
  'read:partner.Partner',
  'write:partner.Partner',
  'read:partner.Address',
  'write:partner.Address',
  'read:partner.AddressDefault',
  'write:partner.AddressDefault',
]

export const online: Record<string, FnSpec> = {
  saveStoreSettings: defineFn({
    input: {
      id: 'id',
      siteId: 'id',
      warehouseId: 'id',
      defaultUomId: 'id',
      pricelistId: 'id?',
      orderPolicy: 'text?',
      active: 'bool?',
    },
    output: { ok: 'bool', id: 'id?', errors: 'json?' },
    effects: [
      'read:website.Site',
      'read:website.SiteMember',
      'read:website_retail.StoreSettings',
      'write:website_retail.StoreSettings',
      'read:stock.Warehouse',
      'read:pricing.Pricelist',
      'read:uom.Unit',
    ],
    idempotent: true,
    agent: true,
    handler: async (ctx: Ctx, args) => {
      if (!(await retailSite(ctx, args.siteId))) return failure(problem('siteId', 'invalidSite'))
      if (!(await canManageStructure(ctx, args.siteId)))
        return { ok: false, errors: [{ field: 'siteId', message: 'website.error.forbidden' }] }
      const policy = String(args.orderPolicy ?? 'quotation')
      if (!ORDER_POLICIES.includes(policy as (typeof ORDER_POLICIES)[number]))
        return failure(problem('orderPolicy', 'invalidOrderPolicy'))
      if (!(await ctx.db.select('stock.Warehouse', { id: args.warehouseId }))[0])
        return failure(problem('warehouseId', 'warehouseUnavailable'))
      if (!(await ctx.db.select('uom.Unit', { id: args.defaultUomId }))[0])
        return failure(problem('defaultUomId', 'uomUnavailable'))
      if (args.pricelistId && !(await ctx.db.select('pricing.Pricelist', { id: args.pricelistId }))[0])
        return failure(problem('pricelistId', 'pricelistUnavailable'))
      const existing = (await ctx.db.select('website_retail.StoreSettings', { id: args.id }))[0]
      if (existing && existing.siteId !== args.siteId)
        return { ok: false, errors: [{ field: 'id', message: 'website.error.immutableOwnership' }] }
      const row = {
        id: args.id,
        siteId: args.siteId,
        warehouseId: args.warehouseId,
        pricelistId: args.pricelistId ?? null,
        defaultUomId: args.defaultUomId,
        orderPolicy: policy,
        active: args.active !== false,
      }
      if (existing) await ctx.db.update('website_retail.StoreSettings', { id: args.id }, row)
      else await ctx.db.insert('website_retail.StoreSettings', row)
      return { ok: true, id: args.id }
    },
  }),

  channelStorefront: defineFn({
    exposure: 'internal',
    anonymous: true,
    input: { siteId: 'id' },
    output: { ok: 'bool', storefront: 'json?', errors: 'json?' },
    effects: ['read:website.Site', 'read:website_retail.StoreSettings', 'read:company.Company'],
    handler: async (ctx: Ctx, args) => {
      const site = await retailSite(ctx, args.siteId)
      if (!site) return failure(problem('siteId', 'invalidSite'))
      const settings = await settingsFor(ctx, args.siteId)
      const company = ctx.scope.company
        ? (await ctx.db.select('company.Company', { id: ctx.scope.company }))[0]
        : null
      return {
        ok: true,
        storefront: {
          siteId: String(site.id),
          name: site.title ?? site.name,
          currency: company?.currency ?? null,
          // False means the catalogue and cart still work and checkout does not:
          // nobody has told this site which warehouse ships an order.
          ordering: settings !== null,
          orderPolicy: settings?.orderPolicy ?? null,
        },
      }
    },
  }),

  listChannelProducts: defineFn({
    exposure: 'internal',
    anonymous: true,
    input: { siteId: 'id', limit: 'int?', offset: 'int?' },
    output: { items: 'json', hasMore: 'bool' },
    effects: [
      ...catalogEffects,
      'read:product_media.Media',
      'read:pricing.Pricelist',
      'read:pricing.PricelistItem',
      ...VARIANT_PRICE_EFFECTS,
      'read:product.Category',
      'read:product.Cost',
      'read:uom.Unit',
    ],
    handler: async (ctx: Ctx, args) => {
      if (!(await retailSite(ctx, args.siteId))) return { items: [], hasMore: false }
      const paging = page(args.limit, args.offset)
      const Catalog = ctx.table('website_retail.CatalogItem')
      // One row past the page, so "is there a next cursor" needs no second count.
      const items = await ctx.db.all(
        from(Catalog)
          .where(eq(Catalog.siteId, args.siteId), eq(Catalog.active, true))
          .orderBy(asc(Catalog.position), asc(Catalog.id))
          .limit(paging.limit + 1)
          .offset(paging.offset),
      )
      const window = items.slice(0, paging.limit)
      if (!window.length) return { items: [], hasMore: false }
      const Product = ctx.table('product.Product')
      const products = await ctx.db.all(
        from(Product).where(
          inArray(
            Product.id,
            window.map((item) => item.productId),
          ),
          eq(Product.active, true),
        ),
      )
      const Template = ctx.table('product.Template')
      const templates = products.length
        ? await ctx.db.all(
            from(Template).where(
              inArray(
                Template.id,
                products.map((product) => product.templateId),
              ),
              eq(Template.active, true),
              eq(Template.saleOk, true),
            ),
          )
        : []
      const productById = new Map(products.map((product) => [String(product.id), product]))
      const templateById = new Map(templates.map((template) => [String(template.id), template]))
      const settings = await settingsFor(ctx, args.siteId)
      const images = await imagesFor(ctx, products)
      const views = []
      for (const item of window) {
        const product = productById.get(String(item.productId))
        const template = product ? templateById.get(String(product.templateId)) : null
        if (!product || !template) continue
        views.push(
          productView(
            product,
            template,
            await priceOf(ctx, settings, product, template),
            images.get(String(product.id)),
          ),
        )
      }
      return { items: views, hasMore: items.length > paging.limit }
    },
  }),

  getChannelProduct: defineFn({
    exposure: 'internal',
    anonymous: true,
    input: { siteId: 'id', productId: 'id' },
    output: { ok: 'bool', product: 'json?', errors: 'json?' },
    effects: [
      ...catalogEffects,
      'read:product_media.Media',
      'read:pricing.Pricelist',
      'read:pricing.PricelistItem',
      ...VARIANT_PRICE_EFFECTS,
      'read:product.Category',
      'read:product.Cost',
      'read:uom.Unit',
    ],
    handler: async (ctx: Ctx, args) => {
      if (!(await retailSite(ctx, args.siteId))) return failure(problem('siteId', 'invalidSite'))
      const held = await sellable(ctx, args.siteId, args.productId)
      if (!held) return failure(problem('productId', 'productUnavailable'))
      const settings = await settingsFor(ctx, args.siteId)
      const images = await imagesFor(ctx, [held.product])
      return {
        ok: true,
        product: productView(
          held.product,
          held.template,
          await priceOf(ctx, settings, held.product, held.template),
          images.get(String(held.product.id)),
        ),
      }
    },
  }),

  /**
   * Hand back a cart the caller can keep using.
   *
   * A shopper who signs in on a second device has an open cart and no token for
   * it, so proving the account is enough to be issued a fresh one. Rotating the
   * token rather than storing it keeps the digest-only rule intact.
   */
  startChannelCart: defineFn({
    exposure: 'internal',
    anonymous: true,
    input: { siteId: 'id', accountId: 'id?', currency: 'text?' },
    output: { ok: 'bool', cart: 'json?', token: 'text?', errors: 'json?' },
    effects: [...cartEffects, 'read:website.Site', 'read:website.CustomerAccount', 'read:company.Company'],
    handler: async (ctx: Ctx, args) => {
      if (!(await retailSite(ctx, args.siteId))) return failure(problem('siteId', 'invalidSite'))
      if (args.accountId) {
        const existing = await openCartForAccount(ctx, args.siteId, args.accountId)
        if (existing) {
          const token = await issueToken(ctx, existing.id)
          const refreshed = (await ctx.db.select('website_retail.Cart', { id: existing.id }))[0]!
          return { ok: true, token, cart: await cartViewOf(ctx, refreshed) }
        }
      }
      const company = ctx.scope.company
        ? (await ctx.db.select('company.Company', { id: ctx.scope.company }))[0]
        : null
      const currency = String(args.currency ?? company?.currency ?? 'VND')
        .trim()
        .toUpperCase()
      if (!/^[A-Z]{3}$/.test(currency)) return failure(problem('currency', 'invalidCurrency'))
      const id = randomUUID()
      const token = randomBytes(24).toString('base64url')
      const row = {
        id,
        siteId: args.siteId,
        tokenDigest: digest(token),
        status: 'open',
        currency,
        accountId: args.accountId ?? null,
        customerName: null,
        customerEmail: null,
        customerPhone: null,
        note: null,
        orderId: null,
        orderName: null,
        submittedAt: null,
        expiresAt: new Date(Date.now() + CART_DAYS * 24 * 60 * 60 * 1000).toISOString(),
      }
      await ctx.db.insert('website_retail.Cart', row)
      return { ok: true, token, cart: await cartViewOf(ctx, row as unknown as Row) }
    },
  }),

  resolveChannelCart: defineFn({
    exposure: 'internal',
    anonymous: true,
    input: { siteId: 'id', token: 'text?', accountId: 'id?' },
    output: { ok: 'bool', cart: 'json?', errors: 'json?' },
    effects: ['read:website_retail.Cart', ...cartViewEffects],
    handler: async (ctx: Ctx, args) => {
      const cart = args.token
        ? await cartOf(ctx, args.token)
        : args.accountId
          ? await openCartForAccount(ctx, args.siteId, args.accountId)
          : null
      // A merged cart's contents now live in another cart, so its old token has
      // nothing left to say; an ordered one is still worth reading as the receipt.
      if (!cart || cart.siteId !== args.siteId || cart.status === 'merged')
        return failure(problem('cart', 'cartUnavailable'))
      // A claimed cart belongs to one account and a bare token no longer opens it.
      if (cart.accountId != null && cart.accountId !== args.accountId)
        return failure(problem('cart', 'cartUnavailable'))
      return { ok: true, cart: await cartViewOf(ctx, cart) }
    },
  }),

  /**
   * Attach the cart in hand to the account that just signed in.
   *
   * The token the shopper holds keeps working and anything already in the
   * account's other open cart is folded into it, because the alternative — two
   * carts, one silently discarded — loses items the shopper chose.
   */
  claimChannelCart: defineFn({
    exposure: 'internal',
    anonymous: true,
    input: { siteId: 'id', token: 'text', accountId: 'id' },
    output: { ok: 'bool', cart: 'json?', merged: 'bool?', errors: 'json?' },
    effects: [...cartEffects, 'read:website.CustomerAccount'],
    idempotent: true,
    handler: async (ctx: Ctx, args) => {
      const cart = await cartOf(ctx, args.token)
      if (!cart || cart.siteId !== args.siteId || cart.status !== 'open')
        return failure(problem('cart', 'cartUnavailable'))
      if (cart.accountId != null && cart.accountId !== args.accountId)
        return failure(problem('cart', 'cartUnavailable'))
      const other = await openCartForAccount(ctx, args.siteId, args.accountId)
      const merging = other && other.id !== cart.id ? other : null
      return await ctx.tx(async (tx) => {
        if (merging) {
          const target = await linesOf(tx, cart.id)
          const byProduct = new Map(target.map((line) => [String(line.productId), line]))
          for (const line of await linesOf(tx, merging.id)) {
            const held = byProduct.get(String(line.productId))
            if (!held) {
              if (byProduct.size >= MAX_CART_LINES) continue
              await tx.db.insert('website_retail.CartLine', {
                id: randomUUID(),
                cartId: cart.id,
                productId: line.productId,
                name: line.name,
                quantity: line.quantity,
                unitPrice: line.unitPrice,
                note: line.note ?? null,
                addedAt: line.addedAt ?? new Date().toISOString(),
              })
              byProduct.set(String(line.productId), line)
              continue
            }
            const a = decimal(held.quantity, 3)
            const b = decimal(line.quantity, 3)
            if (!a || !b) continue
            const scale = Math.max(a.scale, b.scale)
            const units = a.units * 10n ** BigInt(scale - a.scale) + b.units * 10n ** BigInt(scale - b.scale)
            const capped = units > MAX_LINE_QUANTITY * 10n ** BigInt(scale) ? a.units : units
            await tx.db.update(
              'website_retail.CartLine',
              { id: held.id },
              { quantity: quantityText(capped, capped === a.units ? a.scale : scale) },
            )
          }
          await tx.db.update('website_retail.Cart', { id: merging.id }, { status: 'merged' })
        }
        await tx.db.update('website_retail.Cart', { id: cart.id }, { accountId: args.accountId })
        const refreshed = (await tx.db.select('website_retail.Cart', { id: cart.id }))[0]!
        return {
          ok: true,
          merged: merging !== null,
          cart: await cartViewOf(tx, refreshed),
        }
      })
    },
  }),

  /** Set one line to an absolute quantity, and optionally its note; zero removes it. */
  setChannelCartLine: defineFn({
    exposure: 'internal',
    anonymous: true,
    input: {
      siteId: 'id',
      token: 'text',
      accountId: 'id?',
      productId: 'id',
      quantity: 'decimal',
      note: 'text?',
      setNote: 'bool?',
    },
    output: { ok: 'bool', cart: 'json?', errors: 'json?' },
    effects: lineEffects,
    handler: async (ctx: Ctx, args) => {
      const cart = await openCart(ctx, args)
      if (!cart) return failure(problem('cart', 'cartUnavailable'))
      const issue = await writeLine(ctx, cart, await settingsFor(ctx, args.siteId), {
        productId: args.productId,
        quantity: args.quantity,
        ...(args.setNote === true ? { note: args.note ?? null } : {}),
      })
      return issue ? failure(issue) : { ok: true, cart: await cartViewOf(ctx, cart) }
    },
  }),

  /**
   * Write many lines at once: what a storefront kept in the browser before there was a cart.
   *
   * Each line is set to its absolute quantity like a single write. A product that is no longer on
   * sale here, or that staff marked sold out, is skipped and named with which of the two it is,
   * because the shopper's other items should not be lost with it;
   * anything malformed refuses the whole batch and writes nothing. With `replace`, lines the batch
   * does not name are removed, so the cart becomes exactly the list.
   */
  setChannelCartLines: defineFn({
    exposure: 'internal',
    anonymous: true,
    input: { siteId: 'id', token: 'text', accountId: 'id?', lines: 'json', replace: 'bool?' },
    output: { ok: 'bool', cart: 'json?', skipped: 'json?', errors: 'json?' },
    effects: lineEffects,
    handler: async (ctx: Ctx, args) => {
      const cart = await openCart(ctx, args)
      if (!cart) return failure(problem('cart', 'cartUnavailable'))
      const lines = lineInputs(args.lines)
      if (!lines) return failure(problem('lines', 'invalidLines'))
      const settings = await settingsFor(ctx, args.siteId)
      return refusing(() =>
        ctx.tx(async (tx) => {
          const skipped: Array<{ productId: string; reason: 'productUnavailable' | 'productSoldOut' }> = []
          if (args.replace === true) {
            const keep = new Set(lines.map((line) => String(line.productId)))
            const Line = tx.table('website_retail.CartLine')
            for (const line of await linesOf(tx, cart.id))
              if (!keep.has(String(line.productId)))
                await tx.db.del(deleteFrom(Line).where(eq(Line.id, line.id)))
          }
          for (const line of lines) {
            const issue = await writeLine(tx, cart, settings, line)
            if (issue?.code === 'productUnavailable' || issue?.code === 'productSoldOut')
              skipped.push({ productId: String(line.productId), reason: issue.code })
            else if (issue) throw new Refused(failure({ ...issue, params: { productId: line.productId } }))
          }
          return { ok: true, cart: await cartViewOf(tx, cart), skipped }
        }),
      )
    },
  }),

  /** Empty the cart in one step, reward choice included; the cart and its token stay. */
  clearChannelCart: defineFn({
    exposure: 'internal',
    anonymous: true,
    input: { siteId: 'id', token: 'text', accountId: 'id?' },
    output: { ok: 'bool', cart: 'json?', errors: 'json?' },
    effects: cartEffects,
    idempotent: true,
    handler: async (ctx: Ctx, args) => {
      const cart = await openCart(ctx, args)
      if (!cart) return failure(problem('cart', 'cartUnavailable'))
      return ctx.tx(async (tx) => {
        const Line = tx.table('website_retail.CartLine')
        await tx.db.del(deleteFrom(Line).where(eq(Line.cartId, cart.id)))
        await tx.db.update(
          'website_retail.Cart',
          { id: cart.id },
          { loyaltyProgramId: null, loyaltyRewardId: null, loyaltyPoints: null },
        )
        const refreshed = (await tx.db.select('website_retail.Cart', { id: cart.id }))[0]!
        return { ok: true, cart: await cartViewOf(tx, refreshed) }
      })
    },
  }),

  /** What the signed-in shopper may redeem on this cart, and the reward they already chose. */
  channelCartLoyalty: defineFn({
    exposure: 'internal',
    anonymous: true,
    input: { siteId: 'id', token: 'text', accountId: 'id', partnerId: 'id' },
    output: { ok: 'bool', loyalty: 'json?', errors: 'json?' },
    effects: [
      'read:website_retail.Cart',
      'read:website_retail.StoreSettings',
      ...cartViewEffects,
      ...loyaltyEffects,
    ],
    handler: async (ctx: Ctx, args) => {
      const cart = await openCart(ctx, args)
      if (!cart) return failure(problem('cart', 'cartUnavailable'))
      const offer = await loyaltyOffer(ctx, cart, await settingsFor(ctx, args.siteId), args.partnerId)
      return { ok: true, loyalty: { ...offer, applied: (await cartViewOf(ctx, cart)).loyalty } }
    },
  }),

  /**
   * Choose the reward this cart's order will take.
   *
   * The choice is checked against the offer now and kept on the cart; the points are only reserved
   * when the order is placed, where loyalty_sale applies the reward to the real order and refuses it
   * if the cart or the wallet has changed since.
   */
  setChannelCartLoyalty: defineFn({
    exposure: 'internal',
    anonymous: true,
    input: {
      siteId: 'id',
      token: 'text',
      accountId: 'id',
      partnerId: 'id',
      programId: 'id',
      rewardId: 'id',
      points: 'decimal?',
    },
    output: { ok: 'bool', cart: 'json?', errors: 'json?' },
    effects: [...cartEffects, 'read:website_retail.StoreSettings', ...loyaltyEffects],
    handler: async (ctx: Ctx, args) => {
      const cart = await openCart(ctx, args)
      if (!cart || cart.accountId == null) return failure(problem('cart', 'cartUnavailable'))
      const offer = await loyaltyOffer(ctx, cart, await settingsFor(ctx, args.siteId), args.partnerId)
      const reward = offer.programs
        .find((program) => program.programId === String(args.programId))
        ?.rewards.find((row) => row.rewardId === String(args.rewardId))
      if (!reward?.usable) return failure(problem('rewardId', 'loyaltyUnavailable'))
      let points = reward.requiredPoints
      if (reward.discountMode === 'per_point') {
        // Like the points a shopper picks at a till: rounded down to the programme's step.
        const step = reward.pointStep ?? 1
        const asked = Math.floor(Number(args.points ?? reward.maxPoints) / step) * step
        if (!Number.isInteger(asked) || asked < reward.requiredPoints || asked > reward.maxPoints)
          return failure(
            problem('points', 'invalidPoints', { max: reward.maxPoints, min: reward.requiredPoints }),
          )
        points = asked
      }
      await ctx.db.update(
        'website_retail.Cart',
        { id: cart.id },
        { loyaltyProgramId: args.programId, loyaltyRewardId: args.rewardId, loyaltyPoints: String(points) },
      )
      const refreshed = (await ctx.db.select('website_retail.Cart', { id: cart.id }))[0]!
      return { ok: true, cart: await cartViewOf(ctx, refreshed) }
    },
  }),

  removeChannelCartLoyalty: defineFn({
    exposure: 'internal',
    anonymous: true,
    input: { siteId: 'id', token: 'text', accountId: 'id' },
    output: { ok: 'bool', cart: 'json?', errors: 'json?' },
    effects: cartEffects,
    idempotent: true,
    handler: async (ctx: Ctx, args) => {
      const cart = await openCart(ctx, args)
      if (!cart) return failure(problem('cart', 'cartUnavailable'))
      await ctx.db.update(
        'website_retail.Cart',
        { id: cart.id },
        { loyaltyProgramId: null, loyaltyRewardId: null, loyaltyPoints: null },
      )
      const refreshed = (await ctx.db.select('website_retail.Cart', { id: cart.id }))[0]!
      return { ok: true, cart: await cartViewOf(ctx, refreshed) }
    },
  }),

  /** Wards of the current address catalogue matching what a shopper typed, accents optional. */
  searchChannelWards: defineFn({
    exposure: 'internal',
    anonymous: true,
    input: { query: 'text', limit: 'int?' },
    output: { items: 'json' },
    effects: wardEffects,
    handler: async (ctx: Ctx, args) => ({
      items: await searchWards(ctx, args.query, Number(args.limit ?? 20)),
    }),
  }),

  /**
   * Turn the cart into a sales order through Sale's own commands.
   *
   * Nothing about the order is computed here: the number, the prices, the taxes and the totals all
   * come from the functions a salesperson's quotation goes through, so an online order and a desk
   * order cannot drift apart. A guest may order too: they become a partner of their own, and get a
   * receipt proof back, the only way to read the order again without an account. The whole thing is
   * one transaction — a refusal anywhere, a reward included, writes nothing — and a cart that already
   * produced an order replays that order instead of producing a second one.
   */
  submitChannelCart: defineFn({
    exposure: 'internal',
    anonymous: true,
    input: {
      orderId: 'id',
      siteId: 'id',
      token: 'text',
      accountId: 'id?',
      partnerId: 'id?',
      customerName: 'text?',
      customerPhone: 'text?',
      customerEmail: 'text?',
      address: 'text?',
      wardId: 'id?',
      receiverName: 'text?',
      receiverPhone: 'text?',
      deliveryTime: 'text?',
      paymentMethod: 'text?',
      note: 'text?',
    },
    output: { ok: 'bool', order: 'json?', errors: 'json?' },
    effects: [
      ...cartEffects,
      ...catalogEffects,
      ...effectsOf(
        saleFunctions.createOrder,
        saleFunctions.addLine,
        loyaltySaleFunctions.applyReward,
        loyaltySaleFunctions.confirmOrder,
      ),
      ...partyEffects,
      ...wardEffects,
      'read:website.CustomerAccount',
    ],
    idempotent: true,
    handler: async (ctx: Ctx, args) => {
      const cart = await cartOf(ctx, args.token)
      if (!cart || cart.siteId !== args.siteId) return failure(problem('cart', 'cartUnavailable'))
      if ((cart.accountId ?? null) !== (args.accountId ?? null))
        return failure(problem('cart', 'cartUnavailable'))
      if (Boolean(args.accountId) !== Boolean(args.partnerId))
        return failure(problem('cart', 'cartUnavailable'))
      const replay = (held: Row) => ({
        ok: true,
        order: { id: held.orderId, name: held.orderName, orderCode: held.orderName, replayed: true },
      })
      if (cart.status === 'ordered') return replay(cart)
      if (cart.status !== 'open') return failure(problem('cart', 'cartUnavailable'))
      const settings = await settingsFor(ctx, args.siteId)
      if (!settings) return failure(problem('siteId', 'orderingUnavailable'))
      const site = await retailSite(ctx, args.siteId)
      if (!site) return failure(problem('siteId', 'invalidSite'))
      const lines = await linesOf(ctx, cart.id)
      if (!lines.length) return failure(problem('cart', 'emptyCart'))
      const input = await checkoutInput(ctx, args)
      if ('ok' in input) return input
      // Resolved before the transaction so a product that went off sale between
      // cart and checkout is a refusal rather than a half-written order.
      const resolved: Array<{ line: Row; uomId: unknown }> = []
      for (const line of lines) {
        const held = await sellable(ctx, args.siteId, line.productId)
        if (!held) return failure(problem('productId', 'productUnavailable', { productId: line.productId }))
        if (held.item.soldOut === true)
          return failure(problem('productId', 'productSoldOut', { productId: line.productId }))
        resolved.push({ line, uomId: held.template.uomId ?? settings.defaultUomId })
      }
      const reward = args.accountId && cart.loyaltyRewardId ? cart : null
      const orderId = String(args.orderId)
      const outcome = await refusing(() =>
        ctx.tx(async (tx) => {
          // The status read above may be stale: two checkouts of one cart under different keys
          // both pass it. Taking the cart by a write conditioned on `open` lets one through; the
          // other waits on the row, finds it ordered and gives up before writing anything.
          const taken = await tx.db.compareAndSet(
            'website_retail.Cart',
            { id: cart.id },
            { status: 'open' },
            { status: 'ordered' },
          )
          if (!('dryRun' in taken) && !taken.matched)
            throw new Refused(failure(problem('cart', 'cartUnavailable')))
          const partnerId = await orderParty(tx, orderId, args, input)
          const created = (await saleFunctions.createOrder!.handler(tx, {
            id: orderId,
            partnerId,
            warehouseId: settings.warehouseId,
            // The cart was priced by the storefront's pricelist or none; the customer's own sales terms do not apply.
            pricelistId: settings.pricelistId ?? null,
            paymentTermId: null,
            // Nobody on the staff sold it: a web order has no salesperson and no team (D16).
            userId: null,
            teamId: null,
            clientOrderRef: `Web · ${String(site.name ?? site.title ?? site.id)}`.slice(0, 200),
            notes: orderNotes({
              locale: site.defaultLocale,
              site: String(site.name ?? site.title ?? site.id),
              customer: { name: input.customerName, phone: input.customerPhone, email: input.customerEmail },
              address: addressLine({ address: input.address, ward: input.ward }),
              receiver: input.receiver,
              deliveryTime: input.deliveryTime,
              paymentMethod: input.paymentMethod,
              note: input.note,
              lineNotes: resolved
                .filter(({ line }) => line.note)
                .map(({ line }) => ({ product: String(line.name), note: String(line.note) })),
            }),
          })) as Row
          if (created.ok !== true) throw new Refused(rejected('cart', created))
          for (const [index, held] of resolved.entries()) {
            const added = (await saleFunctions.addLine!.handler(tx, {
              id: `${orderId}:${index}`,
              orderId,
              productId: held.line.productId,
              productUomQty: held.line.quantity,
              productUomId: held.uomId,
              sequence: (index + 1) * 10,
            })) as Row
            if (added.ok !== true) throw new Refused(rejected('productId', added))
          }
          if (reward) {
            const applied = (await applyRewardIn(tx, {
              orderId,
              programId: reward.loyaltyProgramId,
              rewardId: reward.loyaltyRewardId,
              ...(reward.loyaltyPoints == null ? {} : { points: String(reward.loyaltyPoints) }),
            })) as Row
            if (applied.ok !== true) throw new Refused(failure(problem('loyalty', 'loyaltyRejected')))
          }
          if (settings.orderPolicy === 'confirm') {
            // loyalty_sale's confirm is Sale's confirm plus finalizing the points this order spends and earns.
            const confirmed = await confirmSaleWithLoyaltyIn(tx, { id: orderId })
            if (confirmed.ok !== true) throw new Refused(rejected('cart', confirmed))
          }
          const order = (await tx.db.select('sale.Order', { id: orderId }))[0]!
          const receiptProof = args.accountId ? null : randomBytes(24).toString('base64url')
          await tx.db.update(
            'website_retail.Cart',
            { id: cart.id },
            {
              status: 'ordered',
              orderId,
              orderName: order.name,
              partnerId,
              customerName: input.customerName,
              customerPhone: input.customerPhone,
              customerEmail: input.customerEmail,
              deliveryStreet: input.address,
              deliveryWardId: input.ward?.id ?? null,
              receiverName: input.receiver?.name ?? null,
              receiverPhone: input.receiver?.phone ?? null,
              deliveryTime: input.deliveryTime,
              paymentMethod: input.paymentMethod,
              note: input.note,
              receiptDigest: receiptProof ? digest(receiptProof) : null,
              submittedAt: new Date().toISOString(),
            },
          )
          return {
            ok: true,
            order: {
              ...orderView(order),
              replayed: false,
              ...(receiptProof ? { receiptProof } : {}),
            },
          }
        }),
      )
      if (outcome.ok === false) {
        // Lost the cart to a checkout that ordered it meanwhile: answer with that order.
        const now = await cartOf(ctx, args.token)
        if (now?.status === 'ordered' && now.orderId) return replay(now)
      }
      return outcome
    },
  }),

  /**
   * A guest's order, read back with the proof its checkout returned.
   *
   * The proof is kept only as a digest on the cart that became the order, matched together with the
   * order's number and the site, and stops opening the order a week after it was placed. Anything
   * else is "not found", so a guessed number or proof learns nothing.
   */
  getChannelReceipt: defineFn({
    exposure: 'internal',
    anonymous: true,
    input: { siteId: 'id', name: 'text', proof: 'text' },
    output: { ok: 'bool', order: 'json?', errors: 'json?' },
    effects: ['read:website_retail.Cart', 'read:sale.Order', 'read:sale.OrderLine', ...wardEffects],
    handler: async (ctx: Ctx, args) => {
      const proof = String(args.proof ?? '')
      if (proof.length < 24 || proof.length > 200) return failure(problem('id', 'orderNotFound'))
      const Cart = ctx.table('website_retail.Cart')
      const cart = await ctx.db.one(
        from(Cart).where(
          eq(Cart.orderName, String(args.name)),
          eq(Cart.siteId, args.siteId),
          eq(Cart.receiptDigest, digest(proof)),
        ),
      )
      const placed = cart?.submittedAt ? new Date(String(cart.submittedAt)).getTime() : 0
      if (!cart?.orderId || Date.now() - placed > RECEIPT_DAYS * 24 * 60 * 60 * 1000)
        return failure(problem('id', 'orderNotFound'))
      const order = (await ctx.db.select('sale.Order', { id: cart.orderId }))[0]
      if (!order) return failure(problem('id', 'orderNotFound'))
      return {
        ok: true,
        order: {
          ...orderView(order),
          lines: await orderLines(ctx, order.id),
          delivery: await deliveryOf(ctx, cart),
        },
      }
    },
  }),

  listChannelOrders: defineFn({
    exposure: 'internal',
    anonymous: true,
    input: { partnerId: 'id', limit: 'int?', offset: 'int?' },
    output: { items: 'json', hasMore: 'bool' },
    effects: ['read:sale.Order'],
    handler: async (ctx: Ctx, args) => {
      const paging = page(args.limit, args.offset)
      const Order = ctx.table('sale.Order')
      const rows = await ctx.db.all(
        from(Order)
          .where(eq(Order.partnerId, args.partnerId))
          .orderBy(asc(Order.dateOrder), asc(Order.id))
          .limit(paging.limit + 1)
          .offset(paging.offset),
      )
      return {
        items: rows.slice(0, paging.limit).map((order) => ({
          id: String(order.id),
          name: order.name,
          state: order.state,
          dateOrder: order.dateOrder,
          currency: order.currency,
          amountTotal: amount(order.amountTotal),
          invoiceStatus: order.invoiceStatus,
        })),
        hasMore: rows.length > paging.limit,
      }
    },
  }),

  /**
   * One of the shopper's orders, by id or by the number staff see on it.
   *
   * Scoped by partner in the query, so a guessed id or number reads nothing.
   */
  getChannelOrder: defineFn({
    exposure: 'internal',
    anonymous: true,
    input: { id: 'text', partnerId: 'id' },
    output: { ok: 'bool', order: 'json?', errors: 'json?' },
    effects: ['read:sale.Order', 'read:sale.OrderLine', 'read:website_retail.Cart', ...wardEffects],
    handler: async (ctx: Ctx, args) => {
      const Order = ctx.table('sale.Order')
      const order =
        (await ctx.db.one(from(Order).where(eq(Order.id, args.id), eq(Order.partnerId, args.partnerId)))) ??
        (await ctx.db.one(from(Order).where(eq(Order.name, args.id), eq(Order.partnerId, args.partnerId))))
      if (!order) return failure(problem('id', 'orderNotFound'))
      const cart = (await ctx.db.select('website_retail.Cart', { orderId: order.id }))[0]
      return {
        ok: true,
        order: {
          ...orderView(order),
          lines: await orderLines(ctx, order.id),
          delivery: await deliveryOf(ctx, cart),
        },
      }
    },
  }),
}
