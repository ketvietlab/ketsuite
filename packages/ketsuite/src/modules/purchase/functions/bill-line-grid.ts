import { defineFn, type Ctx, type Row } from '@ketvietlab/ketjs'
import { DraftMoveBoundaryError, replaceDraftMove } from '../../account/draft-moves.ts'
import { canonicalDecimalText, compareDecimals } from '../../account/money.ts'
import { BILL_MATCH_READS, billMatch } from '../bill-matching.ts'
import { refreshBilled, refreshInvoiceStatus } from '../order-amounts.ts'
import { buildVendorBillLines, quoteVendorBillItem, billsFunctions, type Billable } from './bills.ts'
import { AUTHORIZATION_READ_EFFECTS } from '../../user/authorization.ts'
import { holdsFunction } from '../../product/functions/shared.ts'

class Refused extends Error {
  readonly code: string
  readonly field: string
  constructor(code: string, field = 'changes') {
    super(code)
    this.code = code
    this.field = field
  }
}
const failure = (error: Refused) => ({
  ok: false,
  errors: [{ field: error.field, code: `purchase.billGrid.${error.code}` }],
})
const object = (v: unknown): Row | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : null
const fields = ['quantity', 'priceUnit', 'discount']
async function plan(ctx: Ctx, args: Row) {
  if (
    !(await holdsFunction(ctx, 'purchase.createVendorBill')) ||
    !(await holdsFunction(ctx, 'account.getMove'))
  )
    throw new Refused('permission')
  const move = (await ctx.db.select('account.Move', { id: args.id }))[0]
  if (move?.moveType !== 'in_invoice' || move.state !== 'draft') throw new Refused('draft')
  if (!Number.isSafeInteger(args.expectedRevision) || args.expectedRevision !== Number(move.revision ?? 0))
    throw new Refused('revision', 'expectedRevision')
  if (!Array.isArray(args.changes) || args.changes.length > 500) throw new Refused('changes')
  const lines = await ctx.db.select('account.MoveLine', { moveId: move.id })
  const goods = lines.filter((line) => line.purchaseLineId && line.productId)
  const counterpart = lines.find((line) => line.id === `${move.id}:counterpart` && !line.purchaseLineId)
  if (
    !goods.length ||
    !counterpart ||
    lines.some(
      (line) =>
        line !== counterpart &&
        !goods.some(
          (g) =>
            line.id === g.id ||
            (line.purchaseLineId === g.purchaseLineId &&
              !line.productId &&
              line.taxId &&
              line.id === `${g.id}:tax:${line.taxId}`),
        ),
    )
  )
    throw new Refused('structure')
  const updates = new Map<string, Row>()
  for (const raw of args.changes) {
    const change = object(raw)
    if (
      !change ||
      typeof change.id !== 'string' ||
      updates.has(change.id) ||
      !goods.some((line) => line.id === change.id) ||
      Object.keys(change).some((key) => key !== 'id' && !fields.includes(key))
    )
      throw new Refused('changes')
    const values: Row = {}
    for (const key of fields)
      if (Object.hasOwn(change, key)) {
        if (typeof change[key] !== 'string' || !/^\d+(?:\.\d+)?$/.test(change[key] as string))
          throw new Refused('value')
        const value = canonicalDecimalText(change[key])
        if (
          compareDecimals(value, '0') < 0 ||
          (key !== 'discount' && compareDecimals(value, '0') === 0) ||
          (key === 'discount' && compareDecimals(value, '100') >= 0)
        )
          throw new Refused('value')
        values[key] = value
      }
    updates.set(change.id, values)
  }
  const items: Billable[] = [],
    orderIds = new Set<string>()
  for (const line of goods) {
    if (line.id !== `${move.id}:${line.purchaseLineId}`) throw new Refused('structure')
    const purchaseLine = (await ctx.db.select('purchase.OrderLine', { id: line.purchaseLineId }))[0]
    if (!purchaseLine || purchaseLine.productId !== line.productId) throw new Refused('structure')
    const order = (await ctx.db.select('purchase.Order', { id: purchaseLine.orderId }))[0]
    if (!order || order.partnerId !== move.partnerId || order.state !== 'purchase')
      throw new Refused('structure')
    orderIds.add(String(order.id))
    const changed: Row = { ...line, ...updates.get(String(line.id)), id: line.purchaseLineId }
    const accounts = new Map(
      lines
        .filter((t) => t.purchaseLineId === line.purchaseLineId && !t.productId)
        .map((t) => [String(t.taxId), t.accountId]),
    )
    const item = await quoteVendorBillItem(ctx, changed, String(changed.quantity), move, undefined, accounts)
    if ('ok' in item) throw new Refused('tax')
    items.push({ ...item, accountId: line.accountId })
  }
  const built = buildVendorBillLines(move, items, null, counterpart.accountId)
  const payable = built.lines.find((line) => line.id === counterpart.id)!
  payable.dateMaturity = counterpart.dateMaturity
  payable.name = counterpart.name
  return { move: { ...move, ...built.totals } as Row, lines: built.lines, orderIds }
}
const safely = async (work: () => Promise<Row>) => {
  try {
    return await work()
  } catch (error) {
    if (error instanceof Refused) return failure(error)
    if (error instanceof DraftMoveBoundaryError)
      return failure(new Refused(error.field === 'expectedRevision' ? 'revision' : 'structure', error.field))
    throw error
  }
}
export const previewBillLineGridHandler = (ctx: Ctx, args: Row) =>
  safely(async () => {
    const built = await plan(ctx, args)
    return {
      ok: true,
      changes: args.changes,
      amountUntaxed: built.move.amountUntaxed,
      amountTax: built.move.amountTax,
      amountTotal: built.move.amountTotal,
      match: await billMatch(ctx, built.move, built.lines),
    }
  })
export const applyBillLineGridHandler = (ctx: Ctx, args: Row) =>
  safely(() =>
    ctx.tx(async (tx) => {
      const built = await plan(tx, args)
      await replaceDraftMove(tx, { move: built.move, lines: built.lines }, args.expectedRevision as number)
      for (const id of [...built.orderIds].sort()) {
        await refreshBilled(tx, id)
        await refreshInvoiceStatus(tx, id)
      }
      return {
        ok: true,
        id: built.move.id,
        revision: Number(args.expectedRevision) + 1,
        amountTotal: built.move.amountTotal,
      }
    }),
  )
const effects = [
  ...new Set([
    ...(billsFunctions.createVendorBill!.effects ?? []),
    ...BILL_MATCH_READS,
    ...AUTHORIZATION_READ_EFFECTS,
  ]),
]
const input = { id: 'id', expectedRevision: 'int', changes: 'json' } as const
export const billLineGridFunctions = {
  previewBillLineGrid: defineFn({
    input,
    effects: effects.filter((e) => e.startsWith('read:')),
    handler: previewBillLineGridHandler,
  }),
  applyBillLineGrid: defineFn({ input, effects, idempotent: true, handler: applyBillLineGridHandler }),
}
