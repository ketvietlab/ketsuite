import { and, deleteFrom, eq, from, inArray } from '@ketvietlab/ketjs'
import type { Ctx, FnSpec, Row } from '@ketvietlab/ketjs'
import { functions as stockFunctions } from '../../stock/functions.ts'
import { toProductUnit } from '../../stock/units.ts'
import { MOVE_DEMAND_EFFECTS } from '../../stock/move-demand.ts'
import { InventoryRefused, PickingConflict } from '../../stock/inventory-validation.ts'
import { LotRefused } from '../../stock/lot-policy.ts'
import {
  moneyMinor,
  postStockEntry,
  scaleFor,
  share,
  stockJournalSetting,
  units,
} from '../../stock/valuation.ts'
import { revaluePickingHandler } from '../../stock/functions/revaluation.ts'
import { minorText } from '../../account/money.ts'
import { AUTHORIZATION_READ_EFFECTS, effectiveFunctionKeys } from '../../user/authorization.ts'

import { functions } from './index.ts'

export type InputRow = Record<string, unknown>

export const now = () => new Date().toISOString()
export const clean = (value: unknown): string => String(value ?? '').trim()
export const issue = (field: string, code: string) => ({ field, code })
/**
 * The arguments of a record of use the order makes itself, as closing takes what the BOM asks for the
 * part made: no one recorded or reported it, so it is not a record of use of anyone's (M11). Only the
 * object passed in is marked; nothing posted can be.
 */
export const backflushes = new WeakSet<object>()

class Unwound extends Error {
  result: Row
  constructor(result: Row) {
    super('manufacturing: unwound')
    this.result = result
  }
}

/**
 * What a stock step refuses with, as its own caller would have answered it: a lot that cannot be
 * taken, a stock rule, or a transfer changed under it. Anything else is a fault, and null.
 */
const refusalOf = (error: unknown): Row | null => {
  if (error instanceof Unwound || error instanceof InventoryRefused || error instanceof LotRefused)
    return error.result
  if (error instanceof PickingConflict) return invalid(issue('version', 'manufacturing.error.version'))
  return null
}

/**
 * Runs `body` as one transaction. The stock steps it calls open transactions of their own, which do
 * not nest, so they join this one; a step that fails, even one its caller catches and goes on from,
 * fails the whole, and so does a refusal `body` returns: nothing it wrote is kept (#2244). Run again
 * inside one, it joins it the same way.
 *
 * A step that refused (`refusalOf`) still answers as a refusal, not a fault (T-16): the one `body`
 * passed on when it returned one, the step's own otherwise. A fault is thrown as it was.
 */
export async function atomically(ctx: Ctx, body: (tx: Ctx) => Promise<unknown>): Promise<unknown> {
  try {
    return await ctx.tx(async (tx) => {
      let failed: unknown = null
      const joined = {
        ...tx,
        tx: async <T>(inner: (step: Ctx) => Promise<T>): Promise<T> => {
          try {
            return await inner(joined)
          } catch (error) {
            failed ??= error
            throw error
          }
        },
      } as Ctx
      const result = await body(joined)
      const returned = (result as Row | null)?.ok === false ? (result as Row) : null
      if (failed) {
        const refused = refusalOf(failed)
        if (!refused) throw failed
        throw new Unwound(returned ?? refused)
      }
      if (returned) throw new Unwound(returned)
      return result
    })
  } catch (error) {
    const refused = refusalOf(error)
    if (refused) return refused
    throw error
  }
}

export const invalid = (...errors: Array<{ field: string; code: string }>) => ({ ok: false, errors })
export const WORK_CENTER_CODE = /^[A-Z0-9-]{1,10}$/
/** A row of a grid, numbered as people read it (from 1), for refusals that name it. */
export const lineIssue = (field: string, code: string, line: number) => ({ field, code, params: { line } })
export const CONSUMPTION = ['flexible', 'warning', 'strict'] as const
export const TIME_MODES = ['quantity', 'fixed'] as const
/** A quantity to six decimals, so 0.25 × 1.02 stores as 0.255 rather than its binary neighbour. */
export const exact = (value: number): string => String(Math.round(value * 1e6) / 1e6)
/** A BOM saved before versions has no state, and reads as the one in use. */
export const bomState = (row: Row): string =>
  String(row.state ?? (row.active === false ? 'archived' : 'active'))

export const setWorkCenterActive = async (ctx: Ctx, id: unknown, active: boolean) => {
  const center = (await ours(ctx, 'manufacturing.WorkCenter', { id }))[0]
  if (!center) return invalid(issue('id', 'manufacturing.error.missing'))
  if (center.active !== active) await ctx.db.update('manufacturing.WorkCenter', { id: center.id }, { active })
  return { ok: true, id: String(center.id) }
}

export const positive = (value: unknown): boolean => Number(value) > 0 && Number.isFinite(Number(value))
export const company = (ctx: Ctx): string => {
  if (!ctx.scope.company) throw new Error('manufacturing requires an active company')
  return ctx.scope.company
}
/**
 * Rows belonging to the company being written to, and no other.
 *
 * The company goes into the query rather than into a filter afterwards. Both
 * answer the same set, but the filter form reads every other company's rows
 * first and discards them — and on a shared table like `stock.Move` that is the
 * whole tenant's history to answer for one production order.
 */
export const ours = async (ctx: Ctx, model: string, where: InputRow = {}): Promise<Row[]> =>
  ctx.db.select(model, { ...where, companyId: company(ctx) })

export const effectsOf = (...specs: Array<FnSpec | undefined>): string[] => [
  ...new Set(specs.flatMap((spec) => spec?.effects ?? [])),
]

export const productUnit = async (
  ctx: Ctx,
  productId: unknown,
  uomId: unknown,
  quantity: unknown,
): Promise<{ uomId: string; quantity: number } | null> => {
  if (!positive(quantity)) return null
  return toProductUnit(ctx, productId, uomId, Number(quantity))
}

export const bomDetail = async (ctx: Ctx, row: Row): Promise<Row> => ({
  ...row,
  lines: (await ours(ctx, 'manufacturing.BomLine', { bomId: row.id })).sort(
    (a, b) => Number(a.sequence) - Number(b.sequence),
  ),
  operations: (await ours(ctx, 'manufacturing.Operation', { bomId: row.id })).sort(
    (a, b) => Number(a.sequence) - Number(b.sequence),
  ),
  byproducts: (await ours(ctx, 'manufacturing.Byproduct', { bomId: row.id })).sort(
    (a, b) => Number(a.sequence) - Number(b.sequence),
  ),
})

export const productionDetail = async (ctx: Ctx, row: Row): Promise<Row> => {
  const links = (await ours(ctx, 'manufacturing.ProductionMove', { productionId: row.id })).sort(
    (a, b) => Number(a.sequence) - Number(b.sequence),
  )
  // The moves this production actually links to. Reading the whole move table
  // to find a handful was the detail screen doing work proportional to
  // everything the factory has ever moved.
  const moveIds = links.map((link) => String(link.moveId))
  const M = ctx.table('stock.Move')
  const moves = new Map(
    (moveIds.length
      ? ((await ctx.db.all(
          from(M).where(and(eq(M.companyId, company(ctx)), inArray(M.id, moveIds))),
        )) as Row[])
      : []
    ).map((move) => [String(move.id), move]),
  )
  // A draft says what it will be made of (M11): what was typed for it, or what its BOM asks.
  const plan = row.state === 'draft' ? await draftPlanOf(ctx, row) : null
  return {
    ...row,
    moves: links.map((link) => ({ ...link, move: moves.get(String(link.moveId)) ?? null })),
    workOrders: (await ours(ctx, 'manufacturing.WorkOrder', { productionId: row.id })).sort(
      (a, b) => Number(a.sequence) - Number(b.sequence),
    ),
    ...(plan ? { plan: plan.lines, planSaved: plan.saved } : {}),
  }
}

/** What a BOM line asks of an order `factor` times its quantity, loss included. */
export const lineDemand = (line: Row, factor: number): number =>
  Number(line.productQty) * (1 + Number(line.lossPercent ?? 0) / 100) * factor

/**
 * One material of a draft order (M11): what the order will need of it, in `uomId`, loss included.
 * A line its BOM asks keeps the BOM line's id in `lineId`.
 */
export type PlannedLine = { id: string; productId: string; uomId: string; quantity: string; lineId?: string }

const bySequence = (a: Row, b: Row) => Number(a.sequence) - Number(b.sequence)

/**
 * What a draft order will be made of (M11): the materials typed for it, or else what its BOM asks for
 * its quantity. `saved` says they were typed; an order without a BOM and nothing typed has none.
 */
export const draftPlanOf = async (ctx: Ctx, row: Row): Promise<{ lines: PlannedLine[]; saved: boolean }> => {
  const typed = (await ours(ctx, 'manufacturing.PlannedComponent', { productionId: row.id })).sort(bySequence)
  if (typed.length)
    return {
      saved: true,
      lines: typed.map((line) => ({
        id: String(line.id),
        productId: String(line.productId),
        uomId: String(line.uomId),
        quantity: exact(Number(line.quantity)),
      })),
    }
  const bom = row.bomId ? (await ours(ctx, 'manufacturing.Bom', { id: row.bomId }))[0] : undefined
  if (!bom) return { saved: false, lines: [] }
  const factor = Number(row.productQty) / Number(bom.productQty)
  return {
    saved: false,
    lines: (await ours(ctx, 'manufacturing.BomLine', { bomId: bom.id })).sort(bySequence).map((line) => ({
      id: String(line.id),
      lineId: String(line.id),
      productId: String(line.productId),
      uomId: String(line.productUomId),
      quantity: exact(lineDemand(line, factor)),
    })),
  }
}

/**
 * The materials posted for a draft order, checked (M11): each a goods product in use, not the one the
 * order makes, once each, needing more than nothing. A quantity in another unit is brought to the
 * product's own; one with no unit is in it already.
 */
export const plannedLines = async (
  ctx: Ctx,
  row: Row,
  posted: InputRow[],
): Promise<{ ok: true; lines: PlannedLine[] } | { ok: false; errors: Row[] }> => {
  const errors: Row[] = []
  const lines: PlannedLine[] = []
  const seen = new Set<string>()
  for (const [index, input] of posted.entries()) {
    const productId = clean(input.productId)
    const product = productId ? (await ctx.db.select('product.Product', { id: productId }))[0] : undefined
    const template = product && (await ctx.db.select('product.Template', { id: product.templateId }))[0]
    if (
      !product ||
      !template?.uomId ||
      product.active === false ||
      template.active === false ||
      template.type !== 'goods' ||
      productId === String(row.productId) ||
      seen.has(productId)
    ) {
      errors.push(lineIssue(`plan.${index}.productId`, 'manufacturing.error.planProduct', index + 1))
      continue
    }
    seen.add(productId)
    const converted = await productUnit(ctx, productId, clean(input.uomId) || template.uomId, input.quantity)
    if (!converted) {
      errors.push(lineIssue(`plan.${index}.quantity`, 'manufacturing.error.planQty', index + 1))
      continue
    }
    lines.push({
      id: clean(input.id),
      productId,
      uomId: converted.uomId,
      quantity: exact(converted.quantity),
    })
  }
  return errors.length ? { ok: false, errors } : { ok: true, lines }
}

/** Keeps what was typed for a draft order in place of what it had, in the order posted; none lets go. */
export const writePlan = async (ctx: Ctx, productionId: string, lines: PlannedLine[]): Promise<void> => {
  const P = ctx.table('manufacturing.PlannedComponent')
  await ctx.db.del(deleteFrom(P).where(and(eq(P.companyId, company(ctx)), eq(P.productionId, productionId))))
  for (const [index, line] of lines.entries())
    await ctx.db.insert('manufacturing.PlannedComponent', {
      id: `${productionId}:plan:${index + 1}`,
      productionId,
      productId: line.productId,
      uomId: line.uomId,
      quantity: line.quantity,
      sequence: (index + 1) * 10,
    })
}

export const PLAN_EFFECTS = [
  'read:manufacturing.PlannedComponent',
  'write:manufacturing.PlannedComponent',
  'read:product.Product',
  'read:product.Template',
  'read:uom.Unit',
]

export const validateBomParts = async (
  ctx: Ctx,
  bomId: string,
  lines: InputRow[],
  operations: InputRow[],
  byproducts: InputRow[],
): Promise<Array<{ field: string; code: string; params?: { line: number } }>> => {
  const errors: Array<{ field: string; code: string; params?: { line: number } }> = []
  const operationIds = new Set<string>()
  for (const [index, operation] of operations.entries()) {
    const id = clean(operation.id) || `${bomId}:operation:${index + 1}`
    operation.id = id
    const at = (field: string, code: string) =>
      errors.push(lineIssue(`operations.${index}.${field}`, code, index + 1))
    if (!clean(operation.name)) at('name', 'manufacturing.error.required')
    if (!clean(operation.workCenterId)) at('workCenterId', 'manufacturing.error.operationCenter')
    else if (!(await ours(ctx, 'manufacturing.WorkCenter', { id: operation.workCenterId }))[0])
      at('workCenterId', 'manufacturing.error.missing')
    if (Number(operation.durationExpected ?? 0) < 0) at('durationExpected', 'manufacturing.error.invalid')
    if (operation.timeMode != null && !TIME_MODES.includes(operation.timeMode as never))
      at('timeMode', 'manufacturing.error.invalid')
    operationIds.add(id)
  }
  const validateMaterial = async (part: InputRow, index: number, prefix: string) => {
    const at = (field: string, code: string) =>
      errors.push(lineIssue(`${prefix}.${index}.${field}`, code, index + 1))
    if (!clean(part.productId)) return at('productId', 'manufacturing.error.lineProduct')
    const converted = await productUnit(ctx, part.productId, part.productUomId, part.productQty)
    if (!converted) at('productQty', 'manufacturing.error.lineQty')
    const loss = Number(part.lossPercent ?? 0)
    if (!Number.isFinite(loss) || loss < 0 || loss > 50) at('lossPercent', 'manufacturing.error.lineLoss')
    if (part.operationId && !operationIds.has(String(part.operationId)))
      at('operationId', 'manufacturing.error.missing')
  }
  for (const [index, line] of lines.entries()) await validateMaterial(line, index, 'lines')
  for (const [index, byproduct] of byproducts.entries())
    await validateMaterial(byproduct, index, 'byproducts')
  return errors
}

export const transition = async (
  ctx: Ctx,
  model: string,
  row: Row,
  expectedVersion: number,
  expectedState: string | string[],
  values: InputRow,
) => {
  const states = Array.isArray(expectedState) ? expectedState : [expectedState]
  if (Number(row.version) !== expectedVersion) return false
  if (!states.includes(String(row.state))) return false
  const changed = await ctx.db.compareAndSet(
    model,
    { id: row.id },
    { version: expectedVersion, state: row.state },
    { ...values, version: expectedVersion + 1 },
  )
  return 'dryRun' in changed || changed.matched
}

export const saveBomEffects = [
  'read:manufacturing.Bom',
  'write:manufacturing.Bom',
  'read:manufacturing.BomLine',
  'write:manufacturing.BomLine',
  'read:manufacturing.Byproduct',
  'write:manufacturing.Byproduct',
  'read:manufacturing.Operation',
  'write:manufacturing.Operation',
  'read:manufacturing.WorkCenter',
  // A BOM cannot be edited while an order is built on it, and a rule that
  // cannot read the orders cannot enforce that.
  'read:manufacturing.Production',
  'read:product.Product',
  'read:product.Template',
  'read:uom.Unit',
]

/**
 * Orders that are still living off this BOM.
 *
 * Saving a BOM deletes its lines, operations and by-products and writes them
 * again. That is fine while nothing has been built from it, and destructive the
 * moment something has: a confirmed order's work orders point at operation rows
 * by id, and an edit that drops or reorders an operation leaves them pointing
 * at a row that no longer exists — a reference the schema says cannot be null
 * and now cannot be resolved either.
 *
 * A finished or cancelled order is not in the way. Its work orders still name
 * operations that may vanish, but nothing will act on them again, and refusing
 * to ever edit a BOM that once produced something would make BOMs write-once.
 */
export const productionsHolding = async (ctx: Ctx, bomId: string): Promise<Row[]> =>
  (await ours(ctx, 'manufacturing.Bom', { id: bomId }))[0]
    ? (await ours(ctx, 'manufacturing.Production', { bomId })).filter((row) =>
        ['confirmed', 'in_progress', 'to_close'].includes(String(row.state)),
      )
    : []

export const confirmEffects = [
  // A draft is confirmed with what was typed for it, which may become its product's BOM (M11).
  ...PLAN_EFFECTS,
  'write:manufacturing.Bom',
  'write:manufacturing.BomLine',
  'read:manufacturing.MakeToOrder',
  // Rewriting a BOM in use from an order asks whether the reader may edit BOMs.
  ...AUTHORIZATION_READ_EFFECTS,
  'read:stock.Picking',
  'read:manufacturing.OperatorSkill',
  'read:manufacturing.WorkCenter',
  'read:manufacturing.WorkOrder',
  'read:manufacturing.Bom',
  'read:manufacturing.BomLine',
  'read:manufacturing.Byproduct',
  'read:manufacturing.Operation',
  'read:manufacturing.Production',
  'write:manufacturing.Production',
  'read:manufacturing.ProductionMove',
  'write:manufacturing.ProductionMove',
  'read:manufacturing.WorkOrder',
  'write:manufacturing.WorkOrder',
  'read:stock.PickingType',
  'write:stock.PickingType',
  ...effectsOf(
    stockFunctions.createPicking,
    stockFunctions.addMove,
    stockFunctions.confirmPicking,
    stockFunctions.assignPicking,
  ),
]

/**
 * What this production is still short of, asked of the reservation itself.
 *
 * Reserving is idempotent, so asking again is how a caller finds out where it
 * stands. The alternative — answering an already-confirmed order with an empty
 * list — reports "nothing missing" to whoever presses confirm a second time,
 * and reports it most confidently in exactly the case where the first attempt
 * failed after the transaction committed and nothing was ever reserved.
 */
export const shortagesOf = async (ctx: Ctx, rawPickingId: unknown): Promise<Row[]> => {
  if (!rawPickingId) return []
  const picking = (await ours(ctx, 'stock.Picking', { id: rawPickingId }))[0]
  if (!picking || ['draft', 'done', 'cancel'].includes(String(picking.state))) return []
  const allocation = (await stockFunctions.assignPicking!.handler(ctx, { id: rawPickingId })) as Row
  return (allocation.shortages as Row[] | undefined) ?? []
}

export const consumeEffects = [
  ...new Set([
    'read:manufacturing.Production',
    'write:manufacturing.Production',
    'read:manufacturing.ProductionMove',
    'write:manufacturing.ProductionMove',
    // Lines added on the order beyond its BOM (M11).
    'read:manufacturing.AddedComponent',
    'write:manufacturing.AddedComponent',
    'read:manufacturing.Bom',
    'read:stock.Location',
    'read:stock.Quant',
    'read:stock.MoveLine',
    'read:product.Product',
    'read:product.Template',
    ...MOVE_DEMAND_EFFECTS,
    'read:stock.Picking',
    ...effectsOf(
      stockFunctions.createPicking,
      stockFunctions.addMove,
      stockFunctions.confirmPicking,
      stockFunctions.assignPicking,
      stockFunctions.unreservePicking,
      stockFunctions.completePicking,
    ),
  ]),
]

export type ConsumptionEntry = {
  productId: string
  uomId: string
  /** The open component move this order reserved, if any is left. */
  moveId: string | null
  need: string
  /** Used, net of what was returned. */
  consumed: string
  returned: string
  scrapped: string
  /** What the component move still asks for; a completion takes this as used. */
  remaining: string
  /** Added on the order rather than asked by its BOM: it needs nothing, so using it is never overuse. */
  extra: boolean
  /** Of what was used, how much the source lacked and was taken below zero (M11). */
  short: string
  /**
   * Something of it was recorded on its open component move (a picked line), as the shop floor's
   * own channel records use, before the order counts it as used. The line is then used like any other.
   */
  recorded: boolean
}

/** Each component of an order: what it needs, what is recorded as used, and what is left to take. */
export const consumptionOf = async (ctx: Ctx, productionId: string): Promise<ConsumptionEntry[]> => {
  const links = (await ours(ctx, 'manufacturing.ProductionMove', { productionId })).sort(
    (a, b) => Number(a.sequence) - Number(b.sequence),
  )
  const entries = new Map<
    string,
    ConsumptionEntry & {
      needValue: number
      consumedValue: number
      returnedValue: number
      scrappedValue: number
      shortValue: number
    }
  >()
  for (const link of links) {
    if (!['component', 'consumed', 'returned', 'scrapped'].includes(String(link.kind))) continue
    const move = (await ours(ctx, 'stock.Move', { id: link.moveId }))[0]
    if (!move) continue
    const productId = String(move.productId)
    const entry =
      entries.get(productId) ??
      ({
        productId,
        uomId: String(move.productUomId),
        moveId: null,
        need: '0',
        consumed: '0',
        returned: '0',
        scrapped: '0',
        remaining: '0',
        extra: true,
        short: '0',
        recorded: false,
        needValue: 0,
        consumedValue: 0,
        returnedValue: 0,
        scrappedValue: 0,
        shortValue: 0,
      } as ConsumptionEntry & {
        needValue: number
        consumedValue: number
        returnedValue: number
        scrappedValue: number
        shortValue: number
      })
    if (link.kind === 'component') {
      entry.extra = false
      // An order confirmed before demand was kept reads its move as confirmed.
      entry.needValue += Number(link.demand ?? move.productUomQty)
      if (!['done', 'cancel'].includes(String(move.state))) {
        entry.moveId = String(move.id)
        entry.remaining = String(Number(entry.remaining) + Number(move.productUomQty))
        // What is held for the move is never picked; a cancelled or shrunk line is picked at 0.
        if (
          (await ours(ctx, 'stock.MoveLine', { moveId: move.id })).some(
            (line) => line.picked === true && Number(line.quantity) > 1e-9,
          )
        )
          entry.recorded = true
      }
    } else if (move.state === 'done') {
      if (link.kind === 'consumed') {
        entry.consumedValue += Number(move.productUomQty)
        entry.shortValue += Number(link.short ?? 0)
      } else if (link.kind === 'returned') entry.returnedValue += Number(move.productUomQty)
      else entry.scrappedValue += Number(move.productUomQty)
    }
    // A scrapped product that is not a component of the order is not part of its use.
    if (entry.needValue > 0 || link.kind !== 'scrapped') entries.set(productId, entry)
  }
  return [...entries.values()].map(
    ({ needValue, consumedValue, returnedValue, scrappedValue, shortValue, ...entry }) => ({
      ...entry,
      need: exact(needValue),
      consumed: exact(consumedValue - returnedValue),
      returned: exact(returnedValue),
      scrapped: exact(scrappedValue),
      remaining: exact(Number(entry.remaining)),
      short: exact(shortValue),
    }),
  )
}

export const outputEffects = [
  ...new Set([
    'read:manufacturing.Production',
    'write:manufacturing.Production',
    'read:manufacturing.ProductionMove',
    'write:manufacturing.ProductionMove',
    'read:stock.Lot',
    'read:stock.Picking',
    'read:product.Product',
    'read:product.Template',
    ...MOVE_DEMAND_EFFECTS,
    ...effectsOf(
      stockFunctions.createLot,
      stockFunctions.createPicking,
      stockFunctions.addMove,
      stockFunctions.confirmPicking,
      stockFunctions.saveMoveLine,
      stockFunctions.completePicking,
    ),
  ]),
]

export const UNIT = 1_000_000n

export const costEffects = [
  'read:company.Company',
  'read:stock.ProductValuation',
  'read:product.Cost',
  'read:stock.Move',
  'read:stock.MoveLine',
  'read:manufacturing.Production',
  'read:manufacturing.ProductionMove',
]

/**
 * What a unit of an order's product costs provisionally: the components its BOM asks for (the
 * demand kept at confirmation) at their running average now, or their catalogue cost when none is
 * held, over the order's quantity, in whole minor units of the company currency.
 */
export const provisionalCost = async (ctx: Ctx, row: Row): Promise<string> => {
  const scale = await scaleFor(ctx)
  let total = 0n
  for (const entry of await consumptionOf(ctx, String(row.id))) {
    const held = (await ours(ctx, 'stock.ProductValuation', { productId: entry.productId }))[0]
    const heldUnits = held ? units(held.quantity) : 0n
    const average =
      heldUnits > 0n
        ? share(moneyMinor(held!.value, scale), UNIT, heldUnits)
        : moneyMinor(
            (await ours(ctx, 'product.Cost', { productId: entry.productId }))[0]?.standardPrice ?? 0,
            scale,
          )
    total += share(average, units(entry.need), UNIT)
  }
  const planned = units(row.productQty)
  return minorText(planned > 0n ? share(total, UNIT, planned) : 0n, scale)
}

/**
 * What the components an order kept were worth: its issue transfers' value when they left, less
 * what came back. Scrap is a cost of goods of its own and stays out.
 */
export const issuedValue = async (ctx: Ctx, orderId: string): Promise<bigint> => {
  const scale = await scaleFor(ctx)
  let value = 0n
  for (const link of await ours(ctx, 'manufacturing.ProductionMove', { productionId: orderId })) {
    const sign =
      link.kind === 'component' || link.kind === 'consumed' ? 1n : link.kind === 'returned' ? -1n : 0n
    if (sign !== 0n)
      for (const line of await ours(ctx, 'stock.MoveLine', { moveId: link.moveId }))
        if (line.value != null) value += sign * moneyMinor(line.value, scale)
  }
  return value
}

/** A done transfer of an order's own: one picking, its moves, each linked to the order as `kind`. */
export const bookTransfer = async (
  ctx: Ctx,
  row: Row,
  step: string,
  from: unknown,
  to: unknown,
  lines: Array<{ productId: unknown; uomId: unknown; quantity: number; priceUnit?: string | null }>,
  link: Row,
): Promise<Row> => {
  const links = await ours(ctx, 'manufacturing.ProductionMove', { productionId: row.id })
  const pickingId = nextRecordOf(String(row.id), links, step)
  await stockFunctions.createPicking!.handler(ctx, {
    id: pickingId,
    name: `${String(row.name)} · ${new Date().toISOString().slice(0, 10)}`,
    pickingTypeId: `${company(ctx)}:manufacturing:components`,
    locationId: from,
    locationDestId: to,
    moveType: 'direct',
    scheduledDate: now(),
  })
  for (const [index, line] of lines.entries()) {
    const moveId = `${pickingId}:${String(line.productId)}`
    await stockFunctions.addMove!.handler(ctx, {
      id: moveId,
      name: `${String(row.name)} · ${step} ${index + 1}`,
      pickingId,
      productId: line.productId,
      productUomId: line.uomId,
      productUomQty: exact(line.quantity),
      origin: String(row.name),
    })
    if (line.priceUnit != null)
      await ctx.db.update('stock.Move', { id: moveId }, { priceUnit: line.priceUnit })
    await ctx.db.insertIfAbsent('manufacturing.ProductionMove', {
      id: `${String(row.id)}:move:${String(link.kind)}:${moveId}`,
      productionId: row.id,
      moveId,
      sequence: links.length + index + 1,
      ...link,
    })
  }
  await stockFunctions.confirmPicking!.handler(ctx, { id: pickingId })
  const source = (await ours(ctx, 'stock.Location', { id: from }))[0]
  if (source?.usage === 'internal') await stockFunctions.assignPicking!.handler(ctx, { id: pickingId })
  // Nothing is held at the production location: the lines are what comes back.
  else
    for (const line of lines) {
      const moveId = `${pickingId}:${String(line.productId)}`
      const saved = (await stockFunctions.saveMoveLine!.handler(ctx, {
        id: `${moveId}:line`,
        moveId,
        quantity: exact(line.quantity),
        picked: true,
      })) as Row
      if (saved?.ok === false) return saved
    }
  const completed = (await stockFunctions.completePicking!.handler(ctx, {
    id: pickingId,
    createBackorder: false,
  })) as Row
  if (completed?.ok === false) return completed
  return { ok: true, id: row.id, pickingId }
}

/** The company's place for goods scrapped on the floor, made the first time it is needed. */
export const scrapLocationOf = async (ctx: Ctx): Promise<string> => {
  const id = `${company(ctx)}:manufacturing:scrap`
  if (!(await ours(ctx, 'stock.Location', { id })).length)
    await stockFunctions.saveLocation!.handler(ctx, { id, name: 'Production scrap', usage: 'scrap' })
  return id
}

/**
 * By-products come in at no cost when an order closes, as much of each as the share of the plan
 * that was made; a lot-tracked one gets a lot named after the order.
 */
export const receiveByproducts = async (ctx: Ctx, row: Row, share: number): Promise<void> => {
  const lines: Array<{ productId: unknown; uomId: unknown; quantity: number; priceUnit: string }> = []
  for (const link of await ours(ctx, 'manufacturing.ProductionMove', { productionId: row.id })) {
    if (link.kind !== 'byproduct') continue
    const move = (await ours(ctx, 'stock.Move', { id: link.moveId }))[0]
    if (!move || move.state === 'done') continue
    const quantity = Number(exact(Number(move.productUomQty) * share))
    if (quantity > 0)
      lines.push({ productId: move.productId, uomId: move.productUomId, quantity, priceUnit: '0' })
  }
  if (!lines.length) return
  const links = await ours(ctx, 'manufacturing.ProductionMove', { productionId: row.id })
  const pickingId = nextRecordOf(String(row.id), links, 'byproducts')
  await stockFunctions.createPicking!.handler(ctx, {
    id: pickingId,
    name: `${String(row.name)} · by-products`,
    pickingTypeId: `${company(ctx)}:manufacturing:outputs`,
    locationId: row.productionLocationId,
    locationDestId: row.destinationLocationId,
    moveType: 'direct',
    scheduledDate: now(),
  })
  for (const [index, line] of lines.entries()) {
    const moveId = `${pickingId}:${String(line.productId)}`
    await stockFunctions.addMove!.handler(ctx, {
      id: moveId,
      name: `${String(row.name)} · by-product ${index + 1}`,
      pickingId,
      productId: line.productId,
      productUomId: line.uomId,
      productUomQty: exact(line.quantity),
      origin: String(row.name),
    })
    await ctx.db.update('stock.Move', { id: moveId }, { priceUnit: line.priceUnit })
    await ctx.db.insertIfAbsent('manufacturing.ProductionMove', {
      id: `${String(row.id)}:move:byproduct_output:${moveId}`,
      productionId: row.id,
      moveId,
      kind: 'byproduct_output',
      sequence: links.length + index + 1,
    })
  }
  await stockFunctions.confirmPicking!.handler(ctx, { id: pickingId })
  for (const line of lines) {
    const moveId = `${pickingId}:${String(line.productId)}`
    const product = (await ctx.db.select('product.Product', { id: line.productId }))[0]
    const template = product && (await ctx.db.select('product.Template', { id: product.templateId }))[0]
    let lotId: string | null = null
    if (template?.tracking === 'lot') {
      lotId = `${moveId}:lot`
      await stockFunctions.createLot!.handler(ctx, {
        id: lotId,
        productId: line.productId,
        name: String(row.name),
        ref: String(row.name),
      })
    }
    await stockFunctions.saveMoveLine!.handler(ctx, {
      id: `${moveId}:line`,
      moveId,
      quantity: exact(line.quantity),
      lotId,
      picked: true,
    })
  }
  await stockFunctions.completePicking!.handler(ctx, { id: pickingId, createBackorder: false })
}

export const QUALITY_EFFECTS = [
  'read:manufacturing.QualityCheck',
  'write:manufacturing.QualityCheck',
  'read:manufacturing.Production',
  'read:manufacturing.Bom',
  'read:stock.Lot',
  'read:manufacturing.QualityTemplate',
  'read:manufacturing.QualityCriterion',
  'read:manufacturing.QualityResult',
  'write:manufacturing.QualityResult',
]

export const TRACE_EFFECTS = [
  'read:manufacturing.QualityCheck',
  'read:manufacturing.Production',
  'read:manufacturing.ProductionMove',
  'read:stock.Lot',
  'read:stock.Location',
  'read:stock.Move',
  'read:stock.MoveLine',
  'read:stock.Picking',
  'read:partner.Partner',
]

export const settleEffects = [
  ...costEffects,
  'read:manufacturing.WorkOrder',
  'read:manufacturing.WorkCenter',
  'read:manufacturing.CostSetting',
  'read:stock.Quant',
  'read:stock.Location',
  'read:stock.Revaluation',
  'write:stock.Revaluation',
  'read:stock.ValuationLayer',
  'write:stock.ValuationLayer',
  'write:stock.ProductValuation',
  'write:product.Cost',
  'read:stock.Picking',
  'read:account.Account',
  'read:account.Journal',
  'read:account.Move',
  'write:account.Move',
  'read:account.MoveLine',
  'write:account.MoveLine',
  'read:stock.AccountingSetting',
  'write:manufacturing.Production',
]

/**
 * Settle a closed order's cost. Labour is each operation's minutes at its work center's hourly
 * cost, charged to work in progress (154) against the labour account (622). The difference between
 * what the order consumed plus labour and what its batches entered stock at is split by how much of
 * what it made is still held: that share revalues its last receipt (K63, against 154), the rest goes
 * to cost of goods (632). What cannot be revalued goes to 632 too, so work in progress ends at nought.
 */
export const settleCost = async (ctx: Ctx, row: Row): Promise<void> => {
  const scale = await scaleFor(ctx)
  const setting = await stockJournalSetting(ctx)
  const labourAccount = (await ours(ctx, 'manufacturing.CostSetting'))[0]?.labourAccountId ?? null
  const centers = new Map(
    (await ours(ctx, 'manufacturing.WorkCenter')).map((center) => [String(center.id), center]),
  )
  let labour = 0n
  if (labourAccount)
    for (const work of await ours(ctx, 'manufacturing.WorkOrder', { productionId: row.id })) {
      const hourly = moneyMinor(centers.get(String(work.workCenterId))?.costPerHour ?? 0, scale)
      labour += share(hourly, BigInt(Math.max(0, Number(work.durationActual ?? 0))), 60n)
    }
  const links = await ours(ctx, 'manufacturing.ProductionMove', { productionId: row.id })
  let made = 0n
  let lastOutput: Row | null = null
  for (const link of links)
    if (link.kind === 'output')
      for (const line of await ours(ctx, 'stock.MoveLine', { moveId: link.moveId }))
        if (line.value != null) {
          made += moneyMinor(line.value, scale)
          lastOutput = link
        }
  const difference = (await issuedValue(ctx, String(row.id))) + labour - made
  const ref = String(row.name)
  const date = now()
  if (labour > 0n && setting)
    await postStockEntry(
      ctx,
      { id: `manufacturing-labour:${String(row.id)}`, ref, date },
      [
        {
          key: 'labour',
          name: `${ref} · labour`,
          productId: row.productId,
          quantity: '0',
          priceUnit: null,
          amount: labour,
          debitAccount: String(setting.productionAccountId),
          creditAccount: String(labourAccount),
        },
      ],
      scale,
    )
  // How much of what was made the company still holds, at most what was made.
  const owned = new Set(
    (await ours(ctx, 'stock.Location'))
      .filter((location) => ['internal', 'transit'].includes(String(location.usage)))
      .map((location) => String(location.id)),
  )
  const heldUnits = (await ours(ctx, 'stock.Quant', { productId: row.productId }))
    .filter((quant) => owned.has(String(quant.locationId)))
    .reduce((sum, quant) => sum + units(quant.quantity), 0n)
  const produced = units(row.quantityProduced ?? 0)
  const kept = heldUnits > produced ? produced : heldUnits < 0n ? 0n : heldUnits
  let held = produced > 0n ? share(difference, kept, produced) : 0n
  if (held !== 0n && lastOutput) {
    const move = (await ours(ctx, 'stock.Move', { id: lastOutput.moveId }))[0]
    const revalued = (await revaluePickingHandler(ctx, {
      id: move?.pickingId,
      revaluationId: `manufacturing-settle:${String(row.id)}`,
      moveId: lastOutput.moveId,
      amount: minorText(held, scale),
      account: 'production',
      reason: `${ref} · cost difference`,
    })) as Row
    if (revalued.ok === false) held = 0n
  } else held = 0n
  const sold = difference - held
  if (sold !== 0n && setting)
    await postStockEntry(
      ctx,
      { id: `manufacturing-variance:${String(row.id)}`, ref, date },
      [
        {
          key: 'variance',
          name: `${ref} · cost difference`,
          productId: row.productId,
          quantity: '0',
          priceUnit: null,
          amount: sold > 0n ? sold : -sold,
          debitAccount: String(sold > 0n ? setting.cogsAccountId : setting.productionAccountId),
          creditAccount: String(sold > 0n ? setting.productionAccountId : setting.cogsAccountId),
        },
      ],
      scale,
    )
  await ctx.db.update(
    'manufacturing.Production',
    { id: row.id },
    {
      labourCost: minorText(labour, scale),
      varianceHeld: minorText(held, scale),
      varianceSold: minorText(sold, scale),
    },
  )
}

/**
 * Each component of an order against its BOM: what the BOM asks for what was planned (or, for an
 * order closed short, for what was made), what was used, and the difference.
 */
export const varianceOf = async (ctx: Ctx, row: Row) => {
  const share =
    row.closedShort && Number(row.productQty) > 0
      ? Math.min(1, Number(row.quantityProduced ?? 0) / Number(row.productQty))
      : 1
  return (await consumptionOf(ctx, String(row.id))).map((entry) => {
    const expected = Number(entry.need) * share
    const used = Number(entry.consumed)
    const difference = used - expected
    return {
      productionId: row.id,
      productionName: row.name,
      productionState: row.state,
      productId: entry.productId,
      uomId: entry.uomId,
      expected: exact(expected),
      used: exact(used),
      difference: exact(difference),
      percent: expected > 0 ? exact(Math.round((difference / expected) * 10_000) / 100) : null,
    }
  })
}

/** The skill level a person needs before a work center's work is given to them. */
export const OPERATOR_LEVEL = 2

/**
 * Who takes the next work of a center: among people skilled enough, the one whose level is
 * closest to what is needed, then the one with the least open work, workers before floor leads.
 * Nobody skilled enough leaves the work unassigned rather than guessing. Work given out in the
 * same pass counts as open, so one confirmation spreads its operations.
 */
export const operatorPicker = async (ctx: Ctx) => {
  const skills = await ours(ctx, 'manufacturing.OperatorSkill')
  const open = new Map<string, number>()
  for (const work of await ours(ctx, 'manufacturing.WorkOrder'))
    if (work.operatorId && !['done', 'cancelled'].includes(String(work.state)))
      open.set(String(work.operatorId), (open.get(String(work.operatorId)) ?? 0) + 1)
  return (center: Row | undefined): string | null => {
    if (!center?.skill) return null
    const chosen = skills
      .filter((row) => row.skill === center.skill && Number(row.level) >= OPERATOR_LEVEL)
      .map((row) => ({
        id: String(row.userId),
        gap: Number(row.level) - OPERATOR_LEVEL,
        open: open.get(String(row.userId)) ?? 0,
        lead: row.lead ? 1 : 0,
      }))
      .sort((a, b) => a.gap - b.gap || a.open - b.open || a.lead - b.lead || a.id.localeCompare(b.id))[0]
    if (chosen) open.set(chosen.id, chosen.open + 1)
    return chosen?.id ?? null
  }
}

export const LOG_EFFECTS = ['read:manufacturing.WorkTimeLog', 'write:manufacturing.WorkTimeLog']

/** Typed minutes for a run: a whole number from 1 to 100,000, or null when none were typed. */
export const typedMinutes = (value: unknown): number | null | 'invalid' => {
  if (value == null || clean(value) === '') return null
  const minutes = Number(value)
  return Number.isInteger(minutes) && minutes >= 1 && minutes <= 100_000 ? minutes : 'invalid'
}

/** Open a run of an operation for its operator. */
export const openRun = async (ctx: Ctx, work: Row, operatorId: unknown): Promise<void> => {
  const runs = await ours(ctx, 'manufacturing.WorkTimeLog', { workOrderId: work.id })
  await ctx.db.insert('manufacturing.WorkTimeLog', {
    id: `${String(work.id)}:run:${String(runs.length + 1)}`,
    workOrderId: work.id,
    operatorId: operatorId ?? null,
    startedAt: now(),
    stoppedAt: null,
    minutes: null,
  })
}

/**
 * Close the open run with the minutes typed, or the minutes clocked since it opened; with none open
 * and minutes typed, the run is recorded as it was told. Returns the operation's total minutes.
 */
export const closeRun = async (ctx: Ctx, work: Row, minutes: number | null): Promise<number> => {
  const runs = await ours(ctx, 'manufacturing.WorkTimeLog', { workOrderId: work.id })
  const open = runs.find((run) => !run.stoppedAt)
  const clocked = (run: Row | undefined) =>
    run ? Math.max(0, Math.round((Date.now() - Date.parse(String(run.startedAt))) / 60_000)) : 0
  if (open)
    await ctx.db.update(
      'manufacturing.WorkTimeLog',
      { id: open.id },
      { stoppedAt: now(), minutes: minutes ?? clocked(open) },
    )
  else if (minutes != null)
    await ctx.db.insert('manufacturing.WorkTimeLog', {
      id: `${String(work.id)}:run:${String(runs.length + 1)}`,
      workOrderId: work.id,
      operatorId: work.operatorId ?? null,
      startedAt: now(),
      stoppedAt: now(),
      minutes,
    })
  return (await ours(ctx, 'manufacturing.WorkTimeLog', { workOrderId: work.id })).reduce(
    (sum, run) => sum + Number(run.minutes ?? 0),
    0,
  )
}

/**
 * When a running operation changes hands, close the current run and open the new operator's.
 * Returns a refusal, or null to go on.
 */
export const handOver = async (
  ctx: Ctx,
  work: Row,
  operatorId: unknown,
  typed: unknown,
): Promise<Row | null> => {
  if (work.state !== 'in_progress' || work.operatorId === operatorId) return null
  const minutes = typedMinutes(typed)
  if (minutes === 'invalid') return invalid(issue('minutes', 'manufacturing.error.minutesInvalid'))
  const total = await closeRun(ctx, work, minutes)
  await ctx.db.update('manufacturing.WorkOrder', { id: work.id }, { durationActual: total })
  if (operatorId) await openRun(ctx, work, operatorId)
  return null
}

/** Whether a person may be given a center's work: anyone when it names no skill. */
export const skilledFor = async (ctx: Ctx, center: Row | undefined, userId: string): Promise<boolean> =>
  !center?.skill ||
  (await ours(ctx, 'manufacturing.OperatorSkill', { userId, skill: center.skill })).some(
    (row) => Number(row.level) >= OPERATOR_LEVEL,
  )

/**
 * Close an order whose output was recorded: backflush what nobody recorded for the part made,
 * release the rest of the plan, and either order the remainder or close short.
 */
export const closeRecorded = async (ctx: Ctx, row: Row, workOrders: Row[], rest: string): Promise<Row> => {
  if (!['backorder', 'close'].includes(rest)) return invalid(issue('rest', 'manufacturing.error.invalid'))
  if (!['confirmed', 'in_progress'].includes(String(row.state)))
    return invalid(issue('state', 'manufacturing.error.state'))
  const produced = Number(row.quantityProduced ?? 0)
  if (!(produced > 0)) return invalid(issue('quantityProduced', 'manufacturing.error.nothingMade'))
  const open = workOrders.filter((work) => !['done', 'cancelled'].includes(String(work.state)))
  if (open.length)
    return {
      ok: false,
      errors: [
        {
          field: 'workOrders',
          code: 'manufacturing.error.workLeft',
          params: { operations: open.map((work) => String(work.name)).join(', ') },
        },
      ],
    }
  // What the BOM asks for the part made, less what was recorded, is taken now.
  const share = Math.min(1, produced / Number(row.productQty))
  const totals = (await consumptionOf(ctx, String(row.id)))
    .filter((entry) => Number(entry.consumed) + 1e-9 < Number(entry.need) * share)
    .map((entry) => ({ productId: entry.productId, consumed: exact(Number(entry.need) * share) }))
  if (totals.length) {
    const backflush = { id: row.id, components: totals }
    backflushes.add(backflush)
    const used = (await functions.consumeProduction!.handler(ctx, backflush)) as Row
    if (used.ok === false) return used
  }
  await receiveByproducts(ctx, row, share)
  for (const pickingId of [row.rawPickingId, row.outputPickingId]) {
    const picking = pickingId ? (await ours(ctx, 'stock.Picking', { id: pickingId }))[0] : null
    if (picking && !['done', 'cancel'].includes(String(picking.state)))
      await stockFunctions.cancelPicking!.handler(ctx, { id: picking.id })
  }
  const current = (await ours(ctx, 'manufacturing.Production', { id: row.id }))[0]!
  const short = produced + 1e-9 < Number(row.productQty)
  let backorderId: string | null = null
  if (short && rest === 'backorder') {
    const taken = new Set((await ours(ctx, 'manufacturing.Production')).map((other) => String(other.name)))
    let suffix = 1
    const nameFor = (n: number) => `${String(row.name)}-${String(n).padStart(2, '0')}`
    while (taken.has(nameFor(suffix))) suffix++
    backorderId = `${String(row.id)}:rest:${String(suffix)}`
    const saved = (await functions.saveProduction!.handler(ctx, {
      id: backorderId,
      name: nameFor(suffix),
      bomId: row.bomId ?? null,
      productId: row.productId,
      productQty: exact(Number(row.productQty) - produced),
      productUomId: row.productUomId,
      sourceLocationId: row.sourceLocationId,
      productionLocationId: row.productionLocationId,
      destinationLocationId: row.destinationLocationId,
      scheduledStart: now(),
      origin: String(row.name),
      priority: row.priority ?? null,
    })) as Row
    if (saved.ok === false) return saved
    await ctx.db.update('manufacturing.Production', { id: backorderId }, { backorderOfId: row.id })
    await functions.confirmProduction!.handler(ctx, { id: backorderId, version: Number(saved.version) })
  }
  const changed = await ctx.db.compareAndSet(
    'manufacturing.Production',
    { id: row.id },
    { version: current.version },
    {
      state: 'done',
      finishedAt: now(),
      closedShort: short && rest === 'close',
      version: Number(current.version) + 1,
    },
  )
  if (!('dryRun' in changed) && !changed.matched)
    return invalid(issue('version', 'manufacturing.error.version'))
  await settleCost(ctx, (await ours(ctx, 'manufacturing.Production', { id: row.id }))[0]!)
  return { ok: true, id: row.id, version: Number(current.version) + 1, backorderId }
}

/** `YYMMDD` of a day, the lot a batch made that day is named after unless someone names it. */
export const lotDay = (at: Date): string => at.toISOString().slice(2, 10).replaceAll('-', '')

/**
 * The id of an order's next transfer of one kind (`<order>:consume:3`), numbered after the
 * highest one its links name; product ids may themselves contain colons.
 */
export const nextRecordOf = (orderId: string, links: Row[], step: string): string => {
  const prefix = `${orderId}:${step}:`
  const taken = links
    .map((link) => String(link.moveId))
    .filter((moveId) => moveId.startsWith(prefix))
    .map((moveId) => Number.parseInt(moveId.slice(prefix.length), 10))
    .filter(Number.isFinite)
  return `${prefix}${String(Math.max(0, ...taken) + 1)}`
}

/** Active members of the company who may run the shop floor, by their own name. */
export const operatorCandidates = async (ctx: Ctx): Promise<Array<{ id: string; name: string }>> => {
  const members = await ctx.db.select('user.Membership', { companyId: company(ctx) })
  const people: Array<{ id: string; name: string }> = []
  for (const member of members) {
    const user = (await ctx.db.select('user.User', { id: member.userId }))[0]
    if (!user || user.active === false) continue
    if (ctx.manifest.permissions.coverageRequired) {
      const keys = await effectiveFunctionKeys(ctx, String(user.id))
      if (keys && !keys.includes('manufacturing.startWorkOrder')) continue
    }
    people.push({ id: String(user.id), name: clean(user.name) || String(user.login ?? user.id) })
  }
  return people.sort((a, b) => a.name.localeCompare(b.name, 'vi') || a.id.localeCompare(b.id))
}
