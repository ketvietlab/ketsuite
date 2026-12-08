import { deleteLineCosts, LINE_COST_EFFECTS } from '../sale/line/line-cost.ts'
import { asc, defineFn, deleteFrom, desc, eq, from, inArray } from '@ketvietlab/ketjs'
import type { Ctx, FnSpec, Row } from '@ketvietlab/ketjs'
import {
  addTimeline,
  canEditCase,
  canReadCase,
  commandKey,
  invalid,
  issue,
  normalized,
  now,
} from '../crm/index.ts'
import { VARIANT_NAME_EFFECTS } from '../product/variant/functions.ts'
import { functions as saleFunctions } from '../sale/functions/index.ts'
import { ours } from '../sale/shared/scope.ts'
import { ORDER_SALES_EFFECTS } from '../sale/team/teams.ts'
import { AUTHORIZATION_READ_EFFECTS } from '../user/authorization.ts'

export const quotationEffects = [
  ...LINE_COST_EFFECTS,
  'read:crm.Case',
  'read:crm.Team',
  'read:crm.TeamMember',
  ...AUTHORIZATION_READ_EFFECTS,
  'read:user.User',
  'read:crm.SalesDetail',
  'read:crm_sale.OpportunityQuotation',
  'write:crm_sale.OpportunityQuotation',
  'write:crm.TimelineEntry',
  'read:sale.Sequence',
  'write:sale.Sequence',
  'read:sale.Order',
  'write:sale.Order',
  'read:sale.OrderLine',
  'write:sale.OrderLine',
  'read:partner.Partner',
  'read:stock.Warehouse',
  'read:pricing.Pricelist',
  // A quotation opened from a case takes the customer's pricelist (D14).
  'read:sale.CustomerTerms',
  // ...sold by the customer's salesperson or the person writing it, in their team (D16).
  ...ORDER_SALES_EFFECTS,
  // ...and valid for the company's default number of days (D20).
  'read:sale.Configuration',
  'read:pricing.PricelistItem',
  'read:account.PaymentTerm',
  'read:account.Tax',
  'read:account.Defaults',
  'read:account.ProductTax',
  'read:partner.CompanyTerms',
  'read:company.Company',
  'read:product.Product',
  'read:product.Template',
  'read:product.TemplateUom',
  'read:product.ProductUom',
  'read:product.Category',
  'read:product.Cost',
  // Lines added without a name are named after the variant (P29).
  ...VARIANT_NAME_EFFECTS,
  'read:uom.Unit',
] as const

type ProductInput = {
  id?: string
  productId: string
  productUomId: string
  quantity: unknown
  name?: string
  priceUnit?: unknown
  discount?: unknown
  taxId?: string
}

const productsOf = (value: unknown): ProductInput[] | null => {
  if (value == null) return []
  if (!Array.isArray(value)) return null
  const products: ProductInput[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') return null
    const row = item as Record<string, unknown>
    if (!row.productId || !row.productUomId || !(Number(row.quantity) > 0)) return null
    products.push({
      ...(row.id ? { id: String(row.id) } : {}),
      productId: String(row.productId),
      productUomId: String(row.productUomId),
      quantity: row.quantity,
      ...(row.name ? { name: String(row.name) } : {}),
      ...(row.priceUnit != null ? { priceUnit: row.priceUnit } : {}),
      ...(row.discount != null ? { discount: row.discount } : {}),
      ...(row.taxId ? { taxId: String(row.taxId) } : {}),
    })
  }
  return products
}

export async function createQuotationForCase(
  ctx: Ctx,
  input: {
    id: string
    caseId: string
    warehouseId: string
    pricelistId?: string
    paymentTermId?: string
    validityDate?: string
    notes?: string
    products?: unknown
    idempotencyKey: string
  },
): Promise<Row> {
  if (!ctx.actor) return invalid(issue('actor', 'crm.error.actorRequired'))
  if (!commandKey(input.idempotencyKey))
    return invalid(issue('idempotencyKey', 'crm.error.idempotencyRequired'))
  const products = productsOf(input.products)
  if (!products) return invalid(issue('products', 'crm.error.required'))
  // An order with no lines is a quotation nobody can send. The backend used to
  // call this without any products at all, so every quotation it created was
  // empty; refusing here is what makes the form ask for one.
  if (!products.length) return invalid(issue('products', 'crm_sale.error.productRequired'))
  // A soft error returned from inside a transaction commits it: `adapter.tx`
  // rolls back only on a throw. Returning on a bad product left the order and the
  // lines before it written, with no OpportunityQuotation link and no timeline
  // entry — a sales order nobody meant to create, and a sequence number spent.
  class Refused extends Error {
    result: Row
    constructor(result: Row) {
      super('refused')
      this.result = result
    }
  }
  const refuse = (result: Row): never => {
    throw new Refused(result)
  }
  try {
    return await ctx.tx(async (tx) => {
      const held = (await tx.db.select('crm.Case', { id: input.caseId }))[0]
      // Reading the case is the same permission everywhere else in the CRM asks
      // for; quoting one used to skip it entirely.
      if (!held || !(await canReadCase(tx, held)))
        return refuse(invalid(issue('caseId', 'crm.error.notFound')) as Row)
      if (held.kind !== 'opportunity')
        return refuse(invalid(issue('caseId', 'crm_sale.error.opportunityRequired')) as Row)
      if (!held.partnerId) return refuse(invalid(issue('partnerId', 'crm_sale.error.partnerRequired')) as Row)
      const existing = (
        await tx.db.select('crm_sale.OpportunityQuotation', {
          salesOrderId: input.id,
        })
      )[0]
      if (existing) {
        if (existing.caseId !== input.caseId)
          return refuse(invalid(issue('id', 'crm.error.idempotencyRequired')) as Row)
        const order = (await ours(tx, 'sale.Order', { id: input.id }))[0]
        return { ok: true, id: input.id, name: order?.name }
      }
      const created = (await saleFunctions.createOrder!.handler(tx, {
        id: input.id,
        partnerId: held.partnerId,
        warehouseId: input.warehouseId,
        ...(input.pricelistId ? { pricelistId: input.pricelistId } : {}),
        ...(input.paymentTermId ? { paymentTermId: input.paymentTermId } : {}),
        ...(input.validityDate ? { validityDate: input.validityDate } : {}),
        // The quotation is printed for the customer: its reference and notes are theirs, not the opportunity's id.
        // `OpportunityQuotation` ties it to the opportunity.
        ...(input.notes ? { notes: input.notes } : {}),
      })) as Row
      if (created.ok !== true) return refuse(created)
      for (const [index, product] of products.entries()) {
        const line = (await saleFunctions.addLine!.handler(tx, {
          id: product.id ?? `${input.id}:line:${index + 1}`,
          orderId: input.id,
          productId: product.productId,
          productUomId: product.productUomId,
          productUomQty: product.quantity,
          ...(product.name ? { name: product.name } : {}),
          ...(product.priceUnit != null ? { priceUnit: product.priceUnit } : {}),
          ...(product.discount != null ? { discount: product.discount } : {}),
          ...(product.taxId ? { taxId: product.taxId } : {}),
          sequence: (index + 1) * 10,
        })) as Row
        if (line.ok !== true) return refuse(line)
      }
      await tx.db.insert('crm_sale.OpportunityQuotation', {
        id: `crm-quotation:${input.id}`,
        caseId: input.caseId,
        salesOrderId: input.id,
        createdAt: now(),
      })
      await addTimeline(tx, {
        id: `timeline:${input.caseId}:quotation:${input.id}`,
        caseId: input.caseId,
        eventType: 'quotation_created',
        body: String(created.name ?? input.id),
        metadata: { salesOrderId: input.id },
      })
      return { ok: true, id: input.id, name: created.name }
    })
  } catch (error) {
    if (error instanceof Refused) return error.result
    throw error
  }
}

/** The step a quotation took, as the case's history names it, and the order states that show it was taken. */
const QUOTATION_STEPS: Record<string, { event: string; states: string[] }> = {
  sent: { event: 'quotation_sent', states: ['sent'] },
  accepted: { event: 'quotation_accepted', states: ['sale', 'done'] },
}

/** A refusal thrown so the transaction it happened inside rolls back. */
class QuotationRefused extends Error {
  result: Row
  constructor(result: Row) {
    super('refused')
    this.result = result
  }
}

/** A quotation of a case the actor may read, or the refusal to return. */
const quotationOf = async (ctx: Ctx, caseId: string, orderId: string): Promise<Row> => {
  const held = (await ctx.db.select('crm.Case', { id: caseId }))[0]
  if (!held || !(await canReadCase(ctx, held)))
    throw new QuotationRefused(invalid(issue('caseId', 'crm.error.notFound')) as Row)
  const link = (await ctx.db.select('crm_sale.OpportunityQuotation', { caseId, salesOrderId: orderId }))[0]
  const order = link ? (await ours(ctx, 'sale.Order', { id: orderId }))[0] : undefined
  if (!order) throw new QuotationRefused(invalid(issue('quoteId', 'crm.error.notFound')) as Row)
  return order
}

/**
 * A quotation written again: its lines replaced, priced as the form says, and its validity moved. One already sent
 * goes back to a draft, to be sent again; an accepted one is an order and stays as it is.
 */
export async function reviseQuotationForCase(
  ctx: Ctx,
  input: {
    caseId: string
    orderId: string
    expectedRevision: number
    validityDate?: string
    products?: unknown
    idempotencyKey: string
  },
): Promise<Row> {
  if (!ctx.actor) return invalid(issue('actor', 'crm.error.actorRequired'))
  if (!commandKey(input.idempotencyKey))
    return invalid(issue('idempotencyKey', 'crm.error.idempotencyRequired'))
  const products = productsOf(input.products)
  if (!products) return invalid(issue('products', 'crm.error.required'))
  if (!products.length) return invalid(issue('products', 'crm_sale.error.productRequired'))
  const entry = `timeline:${input.caseId}:quotation-revise:${input.orderId}:${input.idempotencyKey}`
  try {
    return await ctx.tx(async (tx) => {
      const order = await quotationOf(tx, input.caseId, input.orderId)
      // The same request again finds its revision written.
      if ((await tx.db.select('crm.TimelineEntry', { id: entry }))[0])
        return { ok: true, id: input.orderId, revision: Number(order.revision ?? 0) }
      if (!['draft', 'sent'].includes(String(order.state)) || order.locked)
        throw new QuotationRefused(invalid(issue('quoteId', 'crm_sale.error.quotationClosed')) as Row)
      const revision = Number(order.revision ?? 0)
      if (revision !== Number(input.expectedRevision))
        throw new QuotationRefused(
          invalid(issue('version', 'crm.error.stageConflict', { current: revision })) as Row,
        )
      const claimed = await tx.db.compareAndSet(
        'sale.Order',
        { id: input.orderId },
        { revision: order.revision ?? null },
        {
          revision: revision + 1,
          state: 'draft',
          ...(input.validityDate ? { validityDate: input.validityDate } : {}),
        },
      )
      if (!('dryRun' in claimed) && !claimed.matched)
        throw new QuotationRefused(
          invalid(issue('version', 'crm.error.stageConflict', { current: revision })) as Row,
        )
      await deleteLineCosts(tx, 'orderId', input.orderId)
      const L = tx.table('sale.OrderLine')
      await tx.db.del(deleteFrom(L).where(eq(L.orderId, input.orderId)))
      for (const [index, product] of products.entries()) {
        const line = (await saleFunctions.addLine!.handler(tx, {
          id: `${input.orderId}:line:${revision + 1}:${index + 1}`,
          orderId: input.orderId,
          productId: product.productId,
          productUomId: product.productUomId,
          productUomQty: product.quantity,
          ...(product.name ? { name: product.name } : {}),
          ...(product.priceUnit != null ? { priceUnit: product.priceUnit } : {}),
          ...(product.discount != null ? { discount: product.discount } : {}),
          ...(product.taxId ? { taxId: product.taxId } : {}),
          sequence: (index + 1) * 10,
        })) as Row
        if (line.ok !== true) throw new QuotationRefused(line)
      }
      await addTimeline(tx, {
        id: entry,
        caseId: input.caseId,
        eventType: 'quotation_revised',
        body: String(order.name ?? input.orderId),
        metadata: { salesOrderId: input.orderId },
      })
      const after = (await ours(tx, 'sale.Order', { id: input.orderId }))[0]
      return { ok: true, id: input.orderId, revision: Number(after?.revision ?? revision + 1) }
    })
  } catch (error) {
    if (error instanceof QuotationRefused) return error.result
    throw error
  }
}

/** Puts a quotation's sending or acceptance, once the order shows it, on the case's history. */
export async function recordQuotationStep(
  ctx: Ctx,
  input: { caseId: string; orderId: string; step: string; idempotencyKey: string },
): Promise<Row> {
  const step = Object.hasOwn(QUOTATION_STEPS, input.step) ? QUOTATION_STEPS[input.step] : undefined
  if (!step) return invalid(issue('step', 'crm.error.required'))
  if (!commandKey(input.idempotencyKey))
    return invalid(issue('idempotencyKey', 'crm.error.idempotencyRequired'))
  try {
    const order = await quotationOf(ctx, input.caseId, input.orderId)
    if (!step.states.includes(String(order.state)))
      return invalid(issue('quoteId', 'crm_sale.error.quotationClosed'))
    const id = `timeline:${input.caseId}:${step.event}:${input.orderId}:${input.idempotencyKey}`
    if (!(await ctx.db.select('crm.TimelineEntry', { id }))[0])
      await addTimeline(ctx, {
        id,
        caseId: input.caseId,
        eventType: step.event,
        body: String(order.name ?? input.orderId),
        metadata: { salesOrderId: input.orderId },
      })
    return { ok: true, id: input.orderId }
  } catch (error) {
    if (error instanceof QuotationRefused) return error.result
    throw error
  }
}

/** How quotations written in Sales meet opportunities: only those written from one, or attached by hand too. */
export const QUOTATION_POLICIES = ['off', 'attach'] as const

const policyId = (ctx: Ctx) => `crm-sale-quotation-policy:${String(ctx.scope.company ?? '')}`

/** The company's policy; a company that never chose keeps quotations to the opportunity that wrote them. */
export async function quotationPolicyOf(ctx: Ctx): Promise<{ saleQuotations: string; version: number }> {
  const row = (await ctx.db.select('crm_sale.QuotationPolicy', { id: policyId(ctx) }))[0]
  const mode = String(row?.saleQuotations ?? '')
  return {
    saleQuotations: (QUOTATION_POLICIES as readonly string[]).includes(mode) ? mode : 'off',
    version: Number(row?.version ?? 0),
  }
}

/** Saves the company's policy, as of the version the form read. */
export async function saveQuotationPolicy(
  ctx: Ctx,
  input: { saleQuotations: string; expectedVersion?: number | null },
): Promise<Row> {
  const mode = String(input.saleQuotations ?? '')
  if (!(QUOTATION_POLICIES as readonly string[]).includes(mode))
    return invalid(issue('saleQuotations', 'crm_sale.error.policyUnknown'))
  if (!ctx.scope.company) return invalid(issue('company', 'crm.error.notFound'))
  const id = policyId(ctx)
  return ctx.tx(async (tx) => {
    const held = (await tx.db.select('crm_sale.QuotationPolicy', { id }))[0]
    const version = Number(held?.version ?? 0)
    if (input.expectedVersion != null && Number(input.expectedVersion) !== version)
      return invalid(issue('version', 'crm_sale.error.policyChanged'))
    if (!held) {
      await tx.db.insert('crm_sale.QuotationPolicy', {
        id,
        saleQuotations: mode,
        version: 1,
        updatedAt: now(),
      })
      return { ok: true, id, version: 1 }
    }
    const changed = await tx.db.compareAndSet(
      'crm_sale.QuotationPolicy',
      { id },
      { version: held.version },
      { saleQuotations: mode, version: version + 1, updatedAt: now() },
    )
    if (!('dryRun' in changed) && !changed.matched)
      return invalid(issue('version', 'crm_sale.error.policyChanged'))
    return { ok: true, id, version: version + 1 }
  })
}

/**
 * Attaches a quotation written in Sales to an opportunity of the same customer, when the company allows it. A
 * quotation belongs to one opportunity at most; attaching it again to the same one returns it.
 */
export async function attachQuotation(
  ctx: Ctx,
  input: { caseId: string; orderId: string; idempotencyKey: string },
): Promise<Row> {
  if (!commandKey(input.idempotencyKey))
    return invalid(issue('idempotencyKey', 'crm.error.idempotencyRequired'))
  return ctx.tx(async (tx) => {
    const held = (await tx.db.select('crm.Case', { id: input.caseId }))[0]
    if (!held || !(await canEditCase(tx, held))) return invalid(issue('caseId', 'crm.error.notFound'))
    if (held.kind !== 'opportunity') return invalid(issue('caseId', 'crm_sale.error.opportunityRequired'))
    if ((await quotationPolicyOf(tx)).saleQuotations !== 'attach')
      return invalid(issue('quoteId', 'crm_sale.error.attachOff'))
    const order = (await ours(tx, 'sale.Order', { id: input.orderId }))[0]
    if (!order || order.state === 'cancel') return invalid(issue('quoteId', 'crm.error.notFound'))
    if (!held.partnerId || String(order.partnerId) !== String(held.partnerId))
      return invalid(issue('quoteId', 'crm_sale.error.attachCustomer'))
    const taken = (await tx.db.select('crm_sale.OpportunityQuotation', { salesOrderId: input.orderId }))[0]
    if (taken)
      return String(taken.caseId) === input.caseId
        ? { ok: true, id: input.orderId }
        : invalid(issue('quoteId', 'crm_sale.error.attachTaken'))
    await tx.db.insert('crm_sale.OpportunityQuotation', {
      id: `crm-quotation:${input.orderId}`,
      caseId: input.caseId,
      salesOrderId: input.orderId,
      createdAt: now(),
    })
    await addTimeline(tx, {
      id: `timeline:${input.caseId}:quotation_attached:${input.orderId}`,
      caseId: input.caseId,
      eventType: 'quotation_attached',
      body: String(order.name ?? input.orderId),
      metadata: { salesOrderId: input.orderId },
    })
    return { ok: true, id: input.orderId }
  })
}

/** The quotations of a record merged into another follow it, as its messages and activities do. */
export async function followMerge(ctx: Ctx, input: { sourceId: string; targetId: string }): Promise<Row> {
  const [source, target] = await Promise.all([
    ctx.db.select('crm.Case', { id: input.sourceId }),
    ctx.db.select('crm.Case', { id: input.targetId }),
  ])
  if (
    !source[0] ||
    !target[0] ||
    String(source[0].mergedIntoId ?? '') !== input.targetId ||
    !(await canReadCase(ctx, target[0]))
  )
    return invalid(issue('sourceId', 'crm.error.notFound'))
  for (const link of await ctx.db.select('crm_sale.OpportunityQuotation', { caseId: input.sourceId }))
    await ctx.db.update('crm_sale.OpportunityQuotation', { id: link.id }, { caseId: input.targetId })
  return { ok: true, id: input.targetId }
}

/**
 * What a quotation may be written for, as picker rows.
 *
 * `sale.addLine` takes a variant and a unit, so the picker lists variants and
 * carries the unit its template defaults to — otherwise the form would ask a
 * salesperson to name a unit of measure before they can quote anything.
 */
export const saleFunctionsPublic: Record<string, FnSpec> = {
  'sale.listQuotableProducts': defineFn({
    input: { search: 'text?', limit: 'int?' },
    output: { id: 'id', name: 'text', ref: 'text?', uomId: 'id?', listPrice: 'decimal' },
    effects: ['read:product.Product', 'read:product.Template', 'read:uom.Unit'],
    agent: true,
    handler: async (ctx, args) => {
      const T = ctx.table('product.Template')
      const templates = await ctx.db.all(
        from(T).where(eq(T.active, true), eq(T.saleOk, true)).orderBy(asc(T.name)).limit(200),
      )
      if (!templates.length) return []
      const byTemplate = new Map(templates.map((row) => [String(row.id), row]))
      const P = ctx.table('product.Product')
      const variants = await ctx.db.all(
        from(P)
          .where(eq(P.active, true), inArray(P.templateId, [...byTemplate.keys()]))
          .orderBy(asc(P.templateId), asc(P.combinationKey), asc(P.id)),
      )
      const needle = normalized(args.search)
      return variants
        .map((variant) => {
          const template = byTemplate.get(String(variant.templateId))
          const suffix = String(variant.combinationKey ?? '').trim()
          return {
            id: variant.id,
            name: [String(template?.name ?? variant.id), suffix].filter(Boolean).join(' · '),
            ref: variant.defaultCode ? String(variant.defaultCode) : null,
            uomId: template?.uomId ?? null,
            listPrice: template?.listPrice ?? '0',
          }
        })
        .filter(
          (row) => !needle || normalized(row.name).includes(needle) || normalized(row.ref).includes(needle),
        )
        .slice(0, Math.max(1, Math.min(200, Number(args.limit ?? 80) || 80)))
    },
  }),

  /**
   * The quotations already written for a case.
   *
   * `OpportunityQuotation` was written on every quotation and read by nothing,
   * so the sales tab could offer to create a quotation but never showed one.
   */
  'sale.listQuotations': defineFn({
    input: { caseId: 'id' },
    output: {
      id: 'id',
      name: 'text',
      state: 'text',
      amountUntaxed: 'decimal',
      amountTotal: 'decimal',
      currency: 'text',
      createdAt: 'datetime',
    },
    effects: [
      'read:crm.Case',
      'read:crm.Team',
      'read:crm.TeamMember',
      ...AUTHORIZATION_READ_EFFECTS,
      'read:user.User',
      'read:crm_sale.OpportunityQuotation',
      'read:sale.Order',
    ],
    agent: true,
    handler: async (ctx, args) => {
      const held = (await ctx.db.select('crm.Case', { id: args.caseId }))[0]
      if (!held || !(await canReadCase(ctx, held))) return []
      const links = await ctx.db.select('crm_sale.OpportunityQuotation', { caseId: args.caseId })
      if (!links.length) return []
      const O = ctx.table('sale.Order')
      const orders = await ctx.db.all(
        from(O)
          .where(
            inArray(
              O.id,
              links.map((link) => link.salesOrderId),
            ),
          )
          .orderBy(desc(O.dateOrder), asc(O.id)),
      )
      const createdBy = new Map(links.map((link) => [String(link.salesOrderId), link.createdAt]))
      return orders.map((order) => ({
        id: order.id,
        name: order.name,
        state: order.state,
        amountUntaxed: order.amountUntaxed,
        amountTotal: order.amountTotal,
        currency: order.currency,
        createdAt: createdBy.get(String(order.id)) ?? order.dateOrder,
      }))
    },
  }),

  'sale.createQuotation': defineFn({
    input: {
      id: 'id',
      caseId: 'id',
      warehouseId: 'id',
      pricelistId: 'id?',
      paymentTermId: 'id?',
      validityDate: 'datetime?',
      notes: 'text?',
      products: 'json?',
      idempotencyKey: 'text',
    },
    output: { ok: 'bool', id: 'id?', name: 'text?', errors: 'json?' },
    effects: [...quotationEffects],
    idempotent: true,
    agent: true,
    handler: (ctx, args) => createQuotationForCase(ctx, args as never),
  }),

  /**
   * Internal: the sales command route checks `crm_sale.sale.createQuotation` first, as writing a quotation again is
   * writing it. Reading the case is checked here.
   */
  'sale.reviseQuotation': defineFn({
    input: {
      caseId: 'id',
      orderId: 'id',
      expectedRevision: 'int',
      validityDate: 'datetime?',
      products: 'json?',
      idempotencyKey: 'text',
    },
    output: { ok: 'bool', id: 'id?', revision: 'int?', errors: 'json?' },
    effects: [...quotationEffects, 'read:crm.TimelineEntry'],
    exposure: 'internal',
    idempotent: true,
    handler: (ctx, args) => reviseQuotationForCase(ctx, args as never),
  }),

  /**
   * Internal: the sales command route calls it after `sale.sendQuotation` or `sale.confirmOrder` ran as the user;
   * it writes only the history line, once the order shows the step.
   */
  'sale.recordQuotationStep': defineFn({
    input: { caseId: 'id', orderId: 'id', step: 'text', idempotencyKey: 'text' },
    output: { ok: 'bool', id: 'id?', errors: 'json?' },
    effects: [
      'read:crm.Case',
      'read:crm.Team',
      'read:crm.TeamMember',
      ...AUTHORIZATION_READ_EFFECTS,
      'read:user.User',
      'read:crm_sale.OpportunityQuotation',
      'read:sale.Order',
      'read:crm.TimelineEntry',
      'write:crm.TimelineEntry',
    ],
    exposure: 'internal',
    idempotent: true,
    handler: (ctx, args) => recordQuotationStep(ctx, args as never),
  }),

  /** Internal: the sales command route checks `crm.stage.save` first: the policy is part of the pipeline's setup. */
  'sale.saveQuotationPolicy': defineFn({
    input: { saleQuotations: 'text', expectedVersion: 'int?', idempotencyKey: 'text' },
    output: { ok: 'bool', id: 'id?', version: 'int?', errors: 'json?' },
    effects: ['read:crm_sale.QuotationPolicy', 'write:crm_sale.QuotationPolicy'],
    exposure: 'internal',
    idempotent: true,
    handler: (ctx, args) => saveQuotationPolicy(ctx, args as never),
  }),

  /**
   * Internal: the sales command route checks `crm_sale.sale.createQuotation` first, as attaching a quotation is
   * quoting the opportunity. Editing the case is checked here.
   */
  'sale.attachQuotation': defineFn({
    input: { caseId: 'id', orderId: 'id', idempotencyKey: 'text' },
    output: { ok: 'bool', id: 'id?', errors: 'json?' },
    effects: [
      'read:crm.Case',
      'read:crm.Team',
      'read:crm.TeamMember',
      ...AUTHORIZATION_READ_EFFECTS,
      'read:user.User',
      'read:crm_sale.QuotationPolicy',
      'read:crm_sale.OpportunityQuotation',
      'write:crm_sale.OpportunityQuotation',
      'read:sale.Order',
      'write:crm.TimelineEntry',
    ],
    exposure: 'internal',
    idempotent: true,
    handler: (ctx, args) => attachQuotation(ctx, args as never),
  }),

  /** Internal: the sales command route calls it after `crm.case.merge` folded the source into the target. */
  'sale.followMerge': defineFn({
    input: { sourceId: 'id', targetId: 'id' },
    output: { ok: 'bool', id: 'id?', errors: 'json?' },
    effects: [
      'read:crm.Case',
      'read:crm.Team',
      'read:crm.TeamMember',
      ...AUTHORIZATION_READ_EFFECTS,
      'read:user.User',
      'read:crm_sale.OpportunityQuotation',
      'write:crm_sale.OpportunityQuotation',
    ],
    exposure: 'internal',
    idempotent: true,
    handler: (ctx, args) => followMerge(ctx, args as never),
  }),
}
