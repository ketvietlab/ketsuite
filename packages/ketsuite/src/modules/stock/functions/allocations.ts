import { defineFn, deleteFrom, eq } from '@ketvietlab/ketjs'
import type { Ctx, FnSpec, Row } from '@ketvietlab/ketjs'
import { compareQty } from '../../uom/convert.ts'
import { PickingConflict } from '../inventory-validation.ts'
import { quantityText } from '../quantity-text.ts'
import { reservesStock } from '../reservation-policy.ts'
import { ours } from '../scope.ts'
import { reserveEffects, reserveMoveInContext, sourcesUnder } from '../stock-ledger.ts'

/**
 * K61: allocating goods still to come. A receipt not yet done assigns what it brings to the deliveries
 * and transfers waiting for those goods where it brings them; completing the receipt holds what it
 * assigned and received for those operations first, before the queue of K60 offers the rest.
 *
 * Every open operation of the warehouse is a candidate, whichever flow made it: a sales delivery, a
 * sales channel's package or one made by hand. Each candidate carries the source documents its moves
 * name (`origin`), so an operation made for an order elsewhere reads by that order's number. A draft
 * operation is listed as well; completing the receipt confirms it when it holds goods for it.
 */

const EPSILON = 0.000001
const OPEN_RECEIPT = ['draft', 'confirmed', 'waiting', 'assigned']
// A draft operation is a candidate too: a sales channel keeps an order's delivery a draft until the
// warehouse's milestone, and that delivery is what the receipt is bought for. Completing the receipt
// confirms a draft operation it holds goods for (`deliverReceiptAllocations`).
const OPEN_TARGET = ['draft', 'confirmed', 'waiting', 'assigned']
const MOVE_OPEN = (move: Row) => !['done', 'cancel'].includes(String(move.state))

export const ALLOCATION_READ_EFFECTS = [
  'read:stock.ReceiptAllocation',
  'read:stock.Picking',
  'read:stock.PickingType',
  'read:stock.Move',
  'read:stock.MoveLine',
  'read:stock.Location',
  'read:product.Product',
  'read:product.Template',
]

/** What completing a receipt writes for what it allocated (`deliverReceiptAllocations`). */
export const ALLOCATION_DELIVERY_EFFECTS = [
  ...new Set([...ALLOCATION_READ_EFFECTS, 'write:stock.ReceiptAllocation', ...reserveEffects]),
]

const refused = (field: string, messageKey: string, params?: Row): Row => ({
  ok: false,
  errors: [{ field, messageKey, ...(params ? { params } : {}) }],
})

const key = (pickingId: unknown, productId: unknown) => `${String(pickingId)}|${String(productId)}`

/** Whether a receipt may allocate: one bringing goods from outside, not done, and not a customer's return. */
async function allocatingReceipt(ctx: Ctx, receipt: Row | undefined): Promise<Row[] | null> {
  if (!receipt || !OPEN_RECEIPT.includes(String(receipt.state))) return null
  const type = (await ours(ctx, 'stock.PickingType', { id: receipt.pickingTypeId }))[0]
  if (type?.code !== 'incoming') return null
  const moves = await ours(ctx, 'stock.Move', { pickingId: receipt.id })
  if (moves.some((move) => move.originReturnedMoveId)) return null
  return moves.filter((move) => !['done', 'cancel'].includes(String(move.state)))
}

/** What the receipt brings of each product, in the units its moves ask for. */
const broughtBy = (moves: Row[]) => {
  const brings = new Map<string, number>()
  for (const move of moves)
    brings.set(String(move.productId), (brings.get(String(move.productId)) ?? 0) + Number(move.productUomQty))
  return brings
}

/** A product's label as transfers show it: its template's name and its code. */
async function productLabels(ctx: Ctx, productIds: Iterable<string>) {
  const labels = new Map<string, { name: string; code: string }>()
  for (const id of productIds) {
    const product = (await ctx.db.select('product.Product', { id }))[0]
    const template = product ? (await ctx.db.select('product.Template', { id: product.templateId }))[0] : null
    labels.set(id, { name: String(template?.name ?? id), code: String(product?.defaultCode ?? '') })
  }
  return labels
}

/** The open allocations of receipts other than this one, per operation and product. */
async function allocatedElsewhere(ctx: Ctx, receiptId: unknown) {
  const elsewhere = new Map<string, number>()
  const receipts = new Map<string, Row | undefined>()
  for (const row of await ours(ctx, 'stock.ReceiptAllocation')) {
    if (String(row.receiptId) === String(receiptId)) continue
    if (!receipts.has(String(row.receiptId)))
      receipts.set(String(row.receiptId), (await ours(ctx, 'stock.Picking', { id: row.receiptId }))[0])
    if (!OPEN_RECEIPT.includes(String(receipts.get(String(row.receiptId))?.state))) continue
    const at = key(row.pickingId, row.productId)
    elsewhere.set(at, (elsewhere.get(at) ?? 0) + Number(row.quantity))
  }
  return elsewhere
}

type Candidate = {
  pickingId: string
  name: string
  kind: string
  scheduledDate: unknown
  priority: boolean
  origins: string[]
  productId: string
  productName: string
  productCode: string
  demand: number
  reserved: number
  elsewhere: number
  allocated: number
}

/**
 * The operations a receipt may allocate to: each open delivery or transfer of a product the receipt
 * brings whose moves may take goods from where the receipt puts them, still short of its demand or
 * already given some by this receipt. Ordered as the reservation queue takes them: priority first,
 * then the soonest scheduled, then by number.
 */
async function candidatesFor(ctx: Ctx, receipt: Row, moves: Row[]): Promise<Candidate[]> {
  const products = new Set(moves.map((move) => String(move.productId)))
  const saved = new Map(
    (await ours(ctx, 'stock.ReceiptAllocation', { receiptId: receipt.id })).map((row) => [
      key(row.pickingId, row.productId),
      Number(row.quantity),
    ]),
  )
  const elsewhere = await allocatedElsewhere(ctx, receipt.id)
  const types = new Map((await ours(ctx, 'stock.PickingType')).map((type) => [String(type.id), type]))
  const sources = new Map<string, Set<string>>()
  const reachable = async (locationId: unknown) => {
    if (!sources.has(String(locationId)))
      sources.set(String(locationId), new Set(await sourcesUnder(ctx, locationId)))
    return sources.get(String(locationId))!.has(String(receipt.locationDestId))
  }
  const rows: Candidate[] = []
  const pickings = (await ours(ctx, 'stock.Picking'))
    .filter((row) => OPEN_TARGET.includes(String(row.state)) && String(row.id) !== String(receipt.id))
    .filter((row) => reservesStock(types.get(String(row.pickingTypeId))))
  for (const picking of pickings) {
    const pickingMoves = (await ours(ctx, 'stock.Move', { pickingId: picking.id })).filter(
      (move) => MOVE_OPEN(move) && products.has(String(move.productId)),
    )
    const byProduct = new Map<string, Row[]>()
    for (const move of pickingMoves) {
      if (!(await reachable(move.locationId))) continue
      byProduct.set(String(move.productId), [...(byProduct.get(String(move.productId)) ?? []), move])
    }
    for (const [productId, list] of byProduct) {
      const demand = list.reduce((sum, move) => sum + Number(move.productUomQty), 0)
      let reserved = 0
      for (const move of list)
        for (const line of await ours(ctx, 'stock.MoveLine', { moveId: move.id }))
          reserved += Number(line.quantity)
      const allocated = saved.get(key(picking.id, productId)) ?? 0
      if (reserved >= demand - EPSILON && !allocated) continue
      rows.push({
        pickingId: String(picking.id),
        name: String(picking.name),
        kind: String(types.get(String(picking.pickingTypeId))?.code ?? ''),
        scheduledDate: picking.scheduledDate,
        priority: picking.priority === true,
        origins: [...new Set(list.map((move) => String(move.origin ?? '').trim()).filter(Boolean))].sort(),
        productId,
        productName: '',
        productCode: '',
        demand,
        reserved,
        elsewhere: elsewhere.get(key(picking.id, productId)) ?? 0,
        allocated,
      })
    }
  }
  const labels = await productLabels(ctx, new Set(rows.map((row) => row.productId)))
  for (const row of rows) {
    row.productName = labels.get(row.productId)!.name
    row.productCode = labels.get(row.productId)!.code
  }
  return rows.sort(
    (left, right) =>
      Number(right.priority) - Number(left.priority) ||
      String(left.scheduledDate).localeCompare(String(right.scheduledDate)) ||
      left.name.localeCompare(right.name) ||
      left.productCode.localeCompare(right.productCode),
  )
}

/** What an operation may still be given: its shortfall less what other open receipts allocated to it. */
const allowance = (row: Candidate) => Math.max(0, row.demand - row.reserved - row.elsewhere)

export async function getReceiptAllocationHandler(ctx: Ctx, args: Row) {
  const receipt = (await ours(ctx, 'stock.Picking', { id: args.id }))[0]
  if (!receipt) return null
  const moves = await allocatingReceipt(ctx, receipt)
  // A completed receipt shows what it gave; one that never allocates shows nothing.
  if (!moves) {
    const given = await ours(ctx, 'stock.ReceiptAllocation', { receiptId: receipt.id })
    if (!given.length) return { open: false, brings: [], candidates: [], given: [] }
    const labels = await productLabels(ctx, new Set(given.map((row) => String(row.productId))))
    const rows = []
    for (const row of given.sort((a, b) => Number(a.sequence) - Number(b.sequence))) {
      const target = (await ours(ctx, 'stock.Picking', { id: row.pickingId }))[0]
      rows.push({
        pickingId: String(row.pickingId),
        name: String(target?.name ?? row.pickingId),
        productId: String(row.productId),
        productName: labels.get(String(row.productId))!.name,
        productCode: labels.get(String(row.productId))!.code,
        quantity: quantityText(Number(row.quantity)),
        delivered: row.delivered == null ? null : quantityText(Number(row.delivered)),
      })
    }
    return { open: false, brings: [], candidates: [], given: rows }
  }
  const labels = await productLabels(ctx, new Set(moves.map((move) => String(move.productId))))
  return {
    open: true,
    brings: [...broughtBy(moves)].map(([productId, quantity]) => ({
      productId,
      productName: labels.get(productId)!.name,
      productCode: labels.get(productId)!.code,
      quantity: quantityText(quantity),
    })),
    candidates: (await candidatesFor(ctx, receipt, moves)).map((row) => ({
      pickingId: row.pickingId,
      name: row.name,
      kind: row.kind,
      scheduledDate: row.scheduledDate,
      priority: row.priority,
      origins: row.origins,
      productId: row.productId,
      productName: row.productName,
      productCode: row.productCode,
      demand: quantityText(row.demand),
      reserved: quantityText(row.reserved),
      elsewhere: quantityText(row.elsewhere),
      // What this receipt may give it now: what it already gave stays allowed.
      allowance: quantityText(Math.max(allowance(row), row.allocated)),
      allocated: row.allocated ? quantityText(row.allocated) : null,
    })),
    given: [],
  }
}

/**
 * Saves what a receipt allocates, replacing what it allocated before. Each entry names an operation and
 * a product among the receipt's candidates and a quantity: none up to what the operation still lacks
 * less what other open receipts already gave it; in all, no more of a product than the receipt brings.
 * Entries at nought are dropped. The receipt's row and every operation named are locked for the write,
 * so two people saving at once, on this receipt or on two receipts for one operation, or a save racing
 * completion, cannot both win.
 */
export async function allocateReceiptHandler(ctx: Ctx, args: Row) {
  const entries = Array.isArray(args.allocations) ? (args.allocations as Row[]) : null
  if (!entries) return refused('allocations', 'stock.error.allocationInvalid')
  try {
    return await ctx.tx(async (tx) => {
      const receipt = (await ours(tx, 'stock.Picking', { id: args.id }))[0]
      if (!receipt) return refused('id', 'stock.error.allocationReceipt')
      const moves = await allocatingReceipt(tx, receipt)
      if (!moves) return refused('id', 'stock.error.allocationReceipt')
      const lock = await tx.db.compareAndSet(
        'stock.Picking',
        { id: receipt.id },
        { state: receipt.state },
        { state: receipt.state },
      )
      if (!('dryRun' in lock) && !lock.matched) throw new PickingConflict()
      // Every operation named is locked too, in one order, before reading what other receipts gave it:
      // a save from another receipt to the same operation waits for this one and then sees its rows.
      const targets = [...new Set(entries.map((entry) => String(entry.pickingId)))].sort()
      for (const pickingId of targets) {
        const target = (await ours(tx, 'stock.Picking', { id: pickingId }))[0]
        if (!target) continue
        const held = await tx.db.compareAndSet(
          'stock.Picking',
          { id: target.id },
          { state: target.state },
          { state: target.state },
        )
        if (!('dryRun' in held) && !held.matched) throw new PickingConflict()
      }
      const candidates = new Map(
        (await candidatesFor(tx, receipt, moves)).map((row) => [key(row.pickingId, row.productId), row]),
      )
      const brings = broughtBy(moves)
      const given = new Map<string, number>()
      const seen = new Set<string>()
      const kept: Array<{ candidate: Candidate; quantity: number }> = []
      for (const entry of entries) {
        const at = key(entry.pickingId, entry.productId)
        const candidate = candidates.get(at)
        if (!candidate || seen.has(at)) return refused('allocations', 'stock.error.allocationTarget')
        seen.add(at)
        const text = String(entry.quantity ?? '').trim()
        if (!text) continue
        const quantity = Number(text)
        if (!/^\d+(\.\d+)?$/u.test(text) || !Number.isFinite(quantity))
          return refused('allocations', 'stock.error.allocationInvalid')
        if (quantity <= 0) continue
        if (compareQty(quantity, Math.max(allowance(candidate), candidate.allocated), EPSILON) > 0)
          return refused('allocations', 'stock.error.allocationOverDemand', { picking: candidate.name })
        const total = (given.get(candidate.productId) ?? 0) + quantity
        given.set(candidate.productId, total)
        if (compareQty(total, brings.get(candidate.productId) ?? 0, EPSILON) > 0)
          return refused('allocations', 'stock.error.allocationOverReceipt', {
            product: candidate.productName,
          })
        kept.push({ candidate, quantity })
      }
      const Allocation = tx.table('stock.ReceiptAllocation')
      await tx.db.del(deleteFrom(Allocation).where(eq(Allocation.receiptId, receipt.id)))
      let sequence = 0
      for (const { candidate, quantity } of kept)
        await tx.db.insert('stock.ReceiptAllocation', {
          id: `${String(receipt.id)}:${candidate.pickingId}:${candidate.productId}`,
          receiptId: receipt.id,
          pickingId: candidate.pickingId,
          productId: candidate.productId,
          quantity: quantityText(quantity),
          sequence: ++sequence,
          delivered: null,
        })
      return { ok: true, id: receipt.id, allocations: kept.length }
    })
  } catch (error) {
    if (error instanceof PickingConflict) return refused('id', 'stock.error.allocationChanged')
    throw error
  }
}

/**
 * Completing a receipt (inside its transaction): what it allocated and received goes to its operations
 * first, in the order allocated, each up to what is left of what came of the product and what the
 * operation still lacks. An operation done, cancelled or given back by a person (K60) meanwhile takes
 * nothing; a person holding goods for it again takes them from the queue like any other. Each row keeps
 * what it delivered. What did not arrive is carried to the backorder, when there is one, as its own
 * allocation, so it is still held first when the rest comes.
 */
export async function deliverReceiptAllocations(
  tx: Ctx,
  receipt: Row,
  received: Map<string, number>,
): Promise<void> {
  const rows = (await ours(tx, 'stock.ReceiptAllocation', { receiptId: receipt.id })).sort(
    (left, right) => Number(left.sequence) - Number(right.sequence),
  )
  const left = new Map(received)
  for (const row of rows) {
    let wanted = Math.min(Number(row.quantity), left.get(String(row.productId)) ?? 0)
    let delivered = 0
    const target = (await ours(tx, 'stock.Picking', { id: row.pickingId }))[0]
    if (
      target &&
      OPEN_TARGET.includes(String(target.state)) &&
      !target.reservationPaused &&
      wanted > EPSILON
    ) {
      const movesOf = async () =>
        (await ours(tx, 'stock.Move', { pickingId: target.id }))
          .filter((move) => MOVE_OPEN(move) && String(move.productId) === String(row.productId))
          .sort((a, b) => String(a.id).localeCompare(String(b.id)))
      let moves = await movesOf()
      // Goods are held only for a confirmed move: a draft operation allocated to is confirmed here, as
      // a person confirming it would, without the warehouse's own reservation (the queue comes after).
      if (target.state === 'draft' && moves.length) {
        await tx.db.update('stock.Picking', { id: target.id }, { state: 'confirmed' })
        for (const move of await ours(tx, 'stock.Move', { pickingId: target.id }))
          if (move.state === 'draft')
            await tx.db.update('stock.Move', { id: move.id }, { state: 'confirmed' })
        moves = await movesOf()
      }
      for (const move of moves) {
        if (wanted <= EPSILON) break
        const before = (await ours(tx, 'stock.MoveLine', { moveId: move.id })).reduce(
          (sum, line) => sum + Number(line.quantity),
          0,
        )
        const result = await reserveMoveInContext(tx, move, undefined, { limit: wanted })
        if (result.ok !== true) continue
        const taken = Math.max(0, Number(result.reserved) - before)
        wanted -= taken
        delivered += taken
      }
    }
    left.set(String(row.productId), (left.get(String(row.productId)) ?? 0) - delivered)
    await tx.db.update('stock.ReceiptAllocation', { id: row.id }, { delivered: quantityText(delivered) })
  }
}

/** The part of each allocation the receipt did not bring, carried to its backorder. */
export async function carryAllocations(
  tx: Ctx,
  receipt: Row,
  backorderId: string,
  received: Map<string, number>,
): Promise<void> {
  const rows = (await ours(tx, 'stock.ReceiptAllocation', { receiptId: receipt.id })).sort(
    (left, right) => Number(left.sequence) - Number(right.sequence),
  )
  const arrived = new Map(received)
  let sequence = 0
  for (const row of rows) {
    const came = Math.min(Number(row.quantity), arrived.get(String(row.productId)) ?? 0)
    arrived.set(String(row.productId), (arrived.get(String(row.productId)) ?? 0) - came)
    const rest = Number(row.quantity) - came
    if (rest <= EPSILON) continue
    const target = (await ours(tx, 'stock.Picking', { id: row.pickingId }))[0]
    if (!target || !OPEN_TARGET.includes(String(target.state))) continue
    await tx.db.insertIfAbsent('stock.ReceiptAllocation', {
      id: `${backorderId}:${String(row.pickingId)}:${String(row.productId)}`,
      receiptId: backorderId,
      pickingId: row.pickingId,
      productId: row.productId,
      quantity: quantityText(rest),
      sequence: ++sequence,
      delivered: null,
    })
  }
}

export const allocationFunctions: Record<string, FnSpec> = {
  // K61: what a receipt not yet done may allocate, or what a completed one gave.
  getReceiptAllocation: defineFn({
    input: { id: 'id' },
    effects: ALLOCATION_READ_EFFECTS,
    agent: true,
    handler: getReceiptAllocationHandler,
  }),
  allocateReceipt: defineFn({
    input: { id: 'id', allocations: 'json' },
    output: { ok: 'bool', id: 'id?', allocations: 'int?', errors: 'json?' },
    effects: [...ALLOCATION_READ_EFFECTS, 'write:stock.ReceiptAllocation', 'write:stock.Picking'],
    idempotent: true,
    agent: true,
    handler: allocateReceiptHandler,
  }),
}
