import { and, defineFn, deleteFrom, eq, KetError } from '@ketvietlab/ketjs'
import type { Ctx, FnSpec, Row } from '@ketvietlab/ketjs'
import type { ProductRecordSaveExtension } from '../../product/record/save-extension.ts'
import { AUTHORIZATION_READ_EFFECTS, effectiveFunctionKeys } from '../../user/authorization.ts'
import { latestFirst, reportPeople } from './recording.ts'
import { company, ours, type InputRow } from './shared.ts'

/**
 * The products made for the sale that asks for them without a BOM (M11), kept per company behind
 * the manufacturing settings. A product with a BOM in use is made from it whether listed or not.
 */

/** Whether a sale of the product drafts an order although it has no BOM in use. */
export const madeToOrderWithoutBom = async (ctx: Ctx, productId: unknown): Promise<boolean> =>
  productId != null &&
  (await ours(ctx, 'manufacturing.MakeToOrder', { productId: String(productId) })).length > 0

const idOf = (ctx: Ctx, productId: string) => `${company(ctx)}:make-to-order:${productId}`

export const listMakeToOrderHandler = async (ctx: Ctx) =>
  (await ours(ctx, 'manufacturing.MakeToOrder'))
    .map((row) => ({ id: String(row.id), productId: String(row.productId) }))
    .sort((a, b) => a.productId.localeCompare(b.productId))

/**
 * Adds and drops products of the list at once. A product added twice, or dropped when it is not
 * listed, answers as before, so a retried save changes nothing more.
 */
type MakeToOrderChange = { added: string[]; removed: Set<string> }

const changeOf = (args: InputRow): MakeToOrderChange => ({
  added: [...new Set((Array.isArray(args.added) ? args.added : []).map(String))].filter(Boolean),
  removed: new Set((Array.isArray(args.removed) ? args.removed : []).map(String)),
})

/** The added products that cannot be made to order, each on `field(productId)`. */
const refusedAdditions = async (ctx: Ctx, added: readonly string[], field: (productId: string) => string) => {
  const errors: Row[] = []
  for (const productId of added) {
    const product = (await ctx.db.select('product.Product', { id: productId }))[0]
    const template = product && (await ctx.db.select('product.Template', { id: product.templateId }))[0]
    if (!product || product.active === false || template?.active === false || template?.type !== 'goods')
      errors.push({
        field: field(productId),
        code: 'manufacturing.error.makeToOrderProduct',
        params: { product: String(template?.name ?? productId) },
      })
  }
  return errors
}

const writeMakeToOrder = async (tx: Ctx, { added, removed }: MakeToOrderChange) => {
  const M = tx.table('manufacturing.MakeToOrder')
  for (const productId of removed)
    await tx.db.del(deleteFrom(M).where(and(eq(M.productId, productId), eq(M.companyId, company(tx)))))
  for (const productId of added)
    if (!removed.has(productId))
      await tx.db.insertIfAbsent('manufacturing.MakeToOrder', { id: idOf(tx, productId), productId })
}

export const saveMakeToOrderHandler = async (ctx: Ctx, args: InputRow) => {
  const change = changeOf(args)
  const errors = await refusedAdditions(ctx, change.added, () => 'added')
  if (errors.length) return { ok: false, errors }
  await ctx.tx((tx) => writeMakeToOrder(tx, change))
  return { ok: true }
}

const SAVE_MAKE_TO_ORDER = 'manufacturing.saveMakeToOrder'
const saveMakeToOrderEffects = [
  'read:manufacturing.MakeToOrder',
  'write:manufacturing.MakeToOrder',
  'read:product.Product',
  'read:product.Template',
]

/**
 * The product page's "Made to order" switches (`makeToOrder: { added, removed }`), written by its
 * "Save changes" in the save's transaction and under its revision: a refusal leaves nothing of the
 * save written and names the variant's switch (`makeToOrder.<productId>`), so its line opens.
 * Whoever may not change the list (`manufacturing.saveMakeToOrder`) changes none of it.
 */
export const makeToOrderRecordSave: ProductRecordSaveExtension = {
  field: 'makeToOrder',
  type: 'json?',
  effects: [...new Set([...AUTHORIZATION_READ_EFFECTS, ...saveMakeToOrderEffects])],
  write: async (tx, _templateId, value) => {
    const change = changeOf(value && typeof value === 'object' ? (value as InputRow) : {})
    if (!change.added.length && !change.removed.size) return null
    const keys = tx.actor ? await effectiveFunctionKeys(tx, tx.actor) : null
    if (keys !== null && !keys.includes(SAVE_MAKE_TO_ORDER))
      throw new KetError({
        code: 'E_FN_NOT_PERMITTED',
        message: 'this role may not change the products made to order',
        hint: `grant ${SAVE_MAKE_TO_ORDER}, or leave the switches as they are`,
      })
    const errors = await refusedAdditions(tx, change.added, (productId) => `makeToOrder.${productId}`)
    if (errors.length) return { ok: false, errors }
    await writeMakeToOrder(tx, change)
    return null
  },
}

/**
 * The orders a sale opened (M11), for the sale's page: each with its state, whether something on it
 * was used below zero (`short`, as its page marks the line), whether anyone recorded use on it yet
 * and the latest record of use (`latest`): who on the floor reported it, when, and each line's total
 * after it, with the pieces counted where the line is counted in pieces. It reads the order's record
 * of use (#2249) as its page lists it; recording through the staff API writes the same records.
 */
export const listSaleProductionsHandler = async (ctx: Ctx, args: InputRow) => {
  const rows = await ours(ctx, 'manufacturing.Production', { saleOrderId: String(args.saleOrderId) })
  const out: Row[] = []
  for (const row of rows) {
    const links = await ours(ctx, 'manufacturing.ProductionMove', { productionId: row.id })
    const reports = await ours(ctx, 'manufacturing.ConsumptionReport', { productionId: row.id })
    // A save that only dropped or added lines issued nothing: it is no record of use (#2249, F4).
    const latest = reports.filter((report) => report.pickingId != null).sort(latestFirst)[0]
    const person = latest ? await reportPeople(ctx, [latest]) : null
    out.push({
      id: String(row.id),
      name: String(row.name),
      state: String(row.state),
      saleLineId: row.saleLineId == null ? null : String(row.saleLineId),
      productId: String(row.productId),
      productQty: String(row.productQty),
      productUomId: row.productUomId == null ? null : String(row.productUomId),
      short: links.some((link) => link.kind === 'consumed' && Number(link.short ?? 0) > 1e-9),
      reported: latest != null,
      latest:
        latest && person
          ? {
              recordedAt: String(latest.recordedAt),
              reportedBy: person(latest.reportedBy),
              forSale: latest.forSale === true,
              lines: (Array.isArray(latest.lines) ? (latest.lines as Row[]) : []).map((line) => ({
                productId: String(line.productId),
                uomId: line.uomId == null ? null : String(line.uomId),
                consumed: String(line.consumed),
                pieces: line.pieces == null ? null : String(line.pieces),
              })),
            }
          : null,
    })
  }
  return out.sort((a, b) => String(a.name).localeCompare(String(b.name)))
}

export const makeToOrderFunctions: Record<string, FnSpec> = {
  /** The orders a sale opened, with what its page flags on each and who last reported use on it. */
  listSaleProductions: defineFn({
    input: { saleOrderId: 'id' },
    output: {
      id: 'id',
      name: 'text',
      state: 'text',
      saleLineId: 'text?',
      productId: 'id',
      productQty: 'text',
      productUomId: 'text?',
      short: 'bool',
      reported: 'bool',
      latest: 'json?',
    },
    effects: [
      'read:manufacturing.Production',
      'read:manufacturing.ProductionMove',
      'read:manufacturing.ConsumptionReport',
      'read:user.User',
    ],
    handler: listSaleProductionsHandler,
  }),
  /** The products a sale drafts an order for without a BOM. */
  listMakeToOrder: defineFn({
    input: {},
    output: { id: 'id', productId: 'id' },
    effects: ['read:manufacturing.MakeToOrder'],
    agent: true,
    handler: listMakeToOrderHandler,
  }),
  /** Adds products to the list and drops others, by product. */
  saveMakeToOrder: defineFn({
    input: { added: 'json?', removed: 'json?' },
    output: { ok: 'bool', errors: 'json?' },
    effects: saveMakeToOrderEffects,
    idempotent: true,
    agent: true,
    handler: saveMakeToOrderHandler,
  }),
}
