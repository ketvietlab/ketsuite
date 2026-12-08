import type { Ctx, Row } from '@ketvietlab/ketjs'
import { functions as stockFunctions } from '../../stock/functions.ts'
import { insertMoveHandler } from '../../stock/functions/moves.ts'
import { confirmPickingHandler } from '../../stock/functions/pickings.ts'
import { InventoryRefused } from '../../stock/inventory-validation.ts'
import { cancelMove } from '../../stock/move-demand.ts'
import { offerFreedGoods, reserveFreedEffects } from '../../stock/reservation-policy.ts'
import { PICKING_NAME_EFFECTS } from '../../stock/picking-names.ts'
import { reserveEffects, reserveMoveInContext, updatePickingState } from '../../stock/stock-ledger.ts'
import { authorityRefusal, claimRevision, externalOrder, n, SaleRefused } from '../functions/shared.ts'
import { ours } from '../shared/scope.ts'

/**
 * Change the warehouse a confirmed order ships from, while nothing has left for it yet (owner D-15=B,
 * 25-11-2026). In one transaction: the open delivery in the old warehouse is cancelled, which gives back
 * what it held there; a new delivery opens in the new warehouse with the same goods and holds them in its
 * stock; the order then names the new warehouse. Anything the new warehouse cannot hold refuses the whole
 * change, so stock is never left half moved.
 *
 * Refused, changing nothing: the order is cancelled, delivered in part, has goods picked or a parcel
 * booked (`deliveryStarted`, asked again inside the transaction); the warehouse is unknown, archived or
 * of a branch the caller does not work in (`warehouseNotFound`), or is the one it already ships from
 * (`sameWarehouse`); it has no branch, or its branch no active fund (`fundMissing`); money already
 * collected for the order sits in a fund of another branch than the new warehouse's
 * (`collectedOtherBranch`: moving it between funds is not decided).
 */

const refusal = (field: string, code: string, extra: Row = {}) => ({
  ok: false,
  ...extra,
  errors: [{ field, code, message: `sale.error.${code}`, messageKey: `sale.error.${code}` }],
})

/** Money on the order that a fund already holds or awaits: everything not withdrawn or rejected. */
const LIVE_COLLECTION = (row: Row) => !['withdrawn', 'rejected'].includes(String(row.state))

const openMovesOf = async (ctx: Ctx, orderId: unknown) => {
  const moves: Row[] = []
  for (const line of await ours(ctx, 'sale.OrderLine', { orderId }))
    for (const move of await ctx.db.select('stock.Move', { saleLineId: line.id })) moves.push(move)
  return moves
}

/**
 * The order's open delivery, or why it has started: goods delivered or picked, a parcel not cancelled, or
 * a delivery outside the order's warehouse. Asked before the change and again inside its transaction.
 */
const deliveryOf = async (
  ctx: Ctx,
  order: Row,
): Promise<{ open: Row[]; pickingIds: string[] } | { refused: Row }> => {
  const started = { refused: refusal('state', 'deliveryStarted') }
  const moves = await openMovesOf(ctx, order.id)
  if (moves.some((move) => move.state === 'done')) return started
  const open = moves.filter((move) => !['done', 'cancel'].includes(String(move.state)))
  const pickingIds = [
    ...new Set(
      open
        .map((move) => move.pickingId)
        .filter(Boolean)
        .map(String),
    ),
  ]
  for (const pickingId of pickingIds) {
    const picking = (await ours(ctx, 'stock.Picking', { id: pickingId }))[0]
    if (!picking || picking.pickingTypeId !== `${String(order.warehouseId)}:outgoing`) return started
    const parcels = await ours(ctx, 'stock.Shipment', { pickingId })
    if (parcels.some((parcel) => parcel.state !== 'cancel')) return started
  }
  for (const move of open)
    if ((await ctx.db.select('stock.MoveLine', { moveId: move.id })).some((line) => line.picked))
      return started
  return { open, pickingIds }
}

export const changeWarehouseEffects = [
  ...reserveFreedEffects,
  ...PICKING_NAME_EFFECTS,
  ...(stockFunctions.createPicking?.effects ?? []),
  ...(stockFunctions.confirmPicking?.effects ?? []),
  ...(stockFunctions.assignPicking?.effects ?? []),
  ...reserveEffects,
  'read:sale.Order',
  'write:sale.Order',
  'read:sale.OrderLine',
  'read:sale.Collection',
  'read:sale.BranchFund',
  'read:company.Branch',
  'read:stock.Warehouse',
  'read:stock.PickingType',
  'read:stock.Picking',
  'write:stock.Picking',
  'read:stock.Move',
  'write:stock.Move',
  'read:stock.MoveLine',
  'write:stock.MoveLine',
  'read:stock.Location',
  'read:stock.Quant',
  'write:stock.Quant',
  'read:stock.Shipment',
  'read:product.Product',
  'read:product.Template',
  'read:uom.Unit',
]

export async function changeOrderWarehouse(ctx: Ctx, args: Row, options: { inTransaction?: boolean } = {}) {
  const order = (await ours(ctx, 'sale.Order', { id: args.id }))[0]
  if (!order) return refusal('id', 'orderMissing')
  if (externalOrder(order) || order.stockAuthority === 'external') return authorityRefusal()
  if (args.expectedRevision != null && n(order.revision) !== n(args.expectedRevision))
    return refusal('expectedRevision', 'orderChanged')
  if (!['draft', 'sent', 'sale'].includes(String(order.state))) return refusal('state', 'orderClosed')
  const warehouseId = String(args.warehouseId ?? '')
  const warehouse = (await ours(ctx, 'stock.Warehouse', { id: warehouseId }))[0]
  if (!warehouse || warehouse.active === false) return refusal('warehouseId', 'warehouseNotFound')
  if (String(order.warehouseId) === warehouseId) return refusal('warehouseId', 'sameWarehouse')

  // D-14=A/D-16=A: a warehouse ships for its branch, whose fund takes the order's money. One of no branch,
  // or of a branch without an active fund, cannot carry the order, whoever asks; one of a branch the caller
  // does not work in is not theirs to see, so it answers as an unknown one. Called straight over HTTP too.
  const branchId = warehouse.branchId ? String(warehouse.branchId) : null
  const branch = branchId ? (await ours(ctx, 'company.Branch', { id: branchId }))[0] : null
  if (!branchId || !branch) return refusal('warehouseId', 'fundMissing')
  const branches = ctx.scope.branches
  if (branches && !branches.includes(branchId)) return refusal('warehouseId', 'warehouseNotFound')
  if (!(await ours(ctx, 'sale.BranchFund', { branchId })).some((fund) => fund.active !== false))
    return refusal('warehouseId', 'fundMissing')

  // Money held for the order stays in its branch's fund: a warehouse of another branch is not decided.
  const collections = (await ours(ctx, 'sale.Collection', { orderId: order.id })).filter(LIVE_COLLECTION)
  for (const collection of collections) {
    const fund = (await ours(ctx, 'sale.BranchFund', { id: collection.fundId }))[0]
    if (!fund || String(fund.branchId) !== branchId) return refusal('warehouseId', 'collectedOtherBranch')
  }

  const before = await deliveryOf(ctx, order)
  if ('refused' in before) return before.refused

  let pickingId: string | null = null
  try {
    const commit = async (tx: Ctx) => {
      const current = (await ours(tx, 'sale.Order', { id: order.id }))[0]
      if (!current || !(await claimRevision(tx, current, args.expectedRevision ?? current.revision)))
        throw new SaleRefused(refusal('expectedRevision', 'orderChanged'))
      // Picked or booked between the check above and this transaction: the old delivery stays as it is.
      const delivery = await deliveryOf(tx, current)
      if ('refused' in delivery) throw new SaleRefused(delivery.refused)
      const { open, pickingIds } = delivery
      // K20/K60: what the old delivery held goes back to the old warehouse's stock and on to whoever waits for it.
      const freed = new Map<string, unknown[]>()
      const old = new Map<string, Row>()
      for (const move of open) {
        if ((await cancelMove(tx, move)) > 0)
          freed.set(String(move.pickingId), [...(freed.get(String(move.pickingId)) ?? []), move.productId])
      }
      for (const id of pickingIds) {
        old.set(id, (await ours(tx, 'stock.Picking', { id }))[0]!)
        await tx.db.update('stock.Picking', { id }, { state: 'cancel' })
      }
      for (const [id, productIds] of freed) await offerFreedGoods(tx, id, productIds)
      await tx.db.update('sale.Order', { id: order.id }, { warehouseId })

      if (open.length) {
        const first = old.get(pickingIds[0] ?? '') ?? {}
        pickingId = `${String(order.id)}:delivery:${warehouseId}:${n(current.revision) + 1}`
        const created = (await stockFunctions.createPicking!.handler(tx, {
          id: pickingId,
          pickingTypeId: `${warehouseId}:outgoing`,
          scheduledDate: first.scheduledDate ?? undefined,
          moveType: first.moveType ?? order.shippingPolicy ?? 'direct',
        })) as Row
        if (created.ok !== true) throw new SaleRefused(created)
        await tx.db.update('stock.Picking', { id: pickingId }, { partnerId: order.partnerId ?? null })
        for (const move of open) {
          const id = `${String(move.id)}:to:${warehouseId}:${n(current.revision) + 1}`
          const moved = (await insertMoveHandler(tx, {
            id,
            name: move.name,
            pickingId,
            productId: move.productId,
            productUomId: move.productUomId,
            productUomQty: move.productUomQty,
            origin: move.origin ?? order.name,
          })) as Row
          if (moved.ok !== true) throw new SaleRefused(moved)
          await tx.db.update('stock.Move', { id }, { saleLineId: move.saleLineId })
        }
        const confirmed = (await confirmPickingHandler(tx, { id: pickingId })) as Row
        if (confirmed.ok !== true) throw new SaleRefused(confirmed)
        // The new warehouse holds every unit now, whatever its own reservation method, or nothing changes.
        // Reserved inside this transaction: the stock handlers open one of their own.
        const shortages: Row[] = []
        for (const move of await ours(tx, 'stock.Move', { pickingId })) {
          const result = await reserveMoveInContext(tx, move)
          if (result.ok !== true) throw new SaleRefused(result)
          const missing = Math.max(0, Number(move.productUomQty) - Number(result.reserved ?? 0))
          if (missing)
            shortages.push({
              productId: String(move.productId),
              requested: String(move.productUomQty),
              missing: String(missing),
            })
        }
        if (shortages.length) throw new SaleRefused(refusal('warehouseId', 'warehouseShort', { shortages }))
        await updatePickingState(tx, pickingId)
      }
    }
    await (options.inTransaction ? commit(ctx) : ctx.tx(commit))
  } catch (error) {
    if (error instanceof SaleRefused || error instanceof InventoryRefused) return error.result
    throw error
  }
  const after = (await ours(ctx, 'sale.Order', { id: order.id }))[0]!
  return { ok: true, id: order.id, warehouseId, revision: n(after.revision), pickingId }
}
