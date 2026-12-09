import { desc, eq, from, gte, lte, type Ctx, type Row } from '@ketvietlab/ketjs'
import { minorText, moneyMinor, scaleOf } from '../../account/money.ts'
import { depositsOf } from '../invoice/deposits-functions.ts'
import { company, ours, oursIn } from '../shared/scope.ts'
import { paymentOrder } from './shared.ts'
import { refundableSource } from './refunds.ts'

async function actorNames(ctx: Ctx, rows: Row[]) {
  const users = await Promise.all(
    [...new Set(rows.map((row) => row.actorId).filter(Boolean))].map(
      async (id) => (await ctx.db.select('user.User', { id }))[0],
    ),
  )
  return new Map(users.filter(Boolean).map((user) => [user!.id, user!.name]))
}

export async function getOrderPaymentsHandler(ctx: Ctx, args: Row) {
  const order = await paymentOrder(ctx, args.orderId)
  if (!order) return null
  const rows = await ours(ctx, 'sale.OrderPayment', { orderId: order.id })
  const deposits = await depositsOf(ctx, String(order.id))
  const byPayment = new Map(deposits.map((deposit) => [deposit.id, deposit]))
  const counterparts = deposits.map((deposit) => `${String(deposit.moveId)}:counterpart`)
  const partials = (await oursIn(ctx, 'account.PartialReconcile', 'creditMoveId', counterparts)).filter(
    (partial) => partial.state !== 'reversed',
  )
  const debitLines = await oursIn(
    ctx,
    'account.MoveLine',
    'id',
    partials.map((partial) => partial.debitMoveId),
  )
  const linkedMoves = await oursIn(
    ctx,
    'account.Move',
    'id',
    debitLines.map((line) => line.moveId),
  )
  const saleInvoices = new Set(
    linkedMoves.filter((move) => move.moveType === 'out_invoice').map((move) => move.id),
  )
  const invoiceDebits = new Set(
    debitLines.filter((line) => saleInvoices.has(line.moveId)).map((line) => line.id),
  )
  const linked = new Set(rows.map((row) => row.paymentId))
  const scale = scaleOf(order.currency)
  const names = await actorNames(ctx, rows)
  const allocatedToInvoices = new Map<unknown, bigint>()
  for (const partial of partials) {
    if (!invoiceDebits.has(partial.debitMoveId)) continue
    const sum = allocatedToInvoices.get(partial.creditMoveId) ?? 0n
    allocatedToInvoices.set(partial.creditMoveId, sum + moneyMinor(partial.amount, scale))
  }
  const invoiceAmount = (deposit: Row | undefined) =>
    deposit ? (allocatedToInvoices.get(`${String(deposit.moveId)}:counterpart`) ?? 0n) : 0n
  const reservations = new Map<unknown, bigint>()
  for (const row of rows) {
    if (!row.sourceId || row.state === 'cancelled') continue
    reservations.set(row.sourceId, (reservations.get(row.sourceId) ?? 0n) + moneyMinor(row.amount, scale))
  }
  const sources = []
  for (const deposit of deposits) {
    if (deposit.currency !== order.currency || deposit.state === 'reversed') continue
    const available = moneyMinor(deposit.amount, scale) + (reservations.get(deposit.id) ?? 0n)
    if (available <= 0n) continue
    const source = await refundableSource(ctx, order.id, deposit.id)
    if (source)
      sources.push({
        id: deposit.id,
        name: deposit.name,
        method: source.receipt?.method,
        kind: source.receipt?.kind ?? 'deposit',
        available: minorText(available, scale),
      })
  }
  let received = 0n
  let applied = 0n
  const items = rows.map((row) => {
    const deposit = byPayment.get(String(row.paymentId))
    const amount = moneyMinor(row.amount, scale)
    const active = row.state !== 'cancelled' && row.approval !== 'pending'
    const allocated = active ? invoiceAmount(deposit) : 0n
    if (active) {
      received += amount
      applied += allocated
    }
    return {
      id: row.id,
      name: deposit?.name ?? row.id,
      kind: row.kind,
      method: row.method,
      amount: row.amount,
      state: row.state,
      approval: row.approval,
      date: row.date,
      actor: names.get(row.actorId),
      reference: row.reference,
      note: row.note,
      cancelReason: row.cancelReason,
      applied: minorText(allocated, scale),
      own: row.actorId === ctx.actor,
    }
  })
  for (const deposit of deposits) {
    if (linked.has(deposit.id) || deposit.currency !== order.currency) continue
    const active = deposit.state !== 'reversed'
    const amount = moneyMinor(deposit.amount, scale)
    const allocated = active ? invoiceAmount(deposit) : 0n
    if (active) {
      received += amount
      applied += allocated
    }
    items.push({
      id: deposit.id,
      name: deposit.name,
      kind: 'deposit',
      method: null,
      amount: deposit.amount,
      state: active ? 'legacy' : 'cancelled',
      approval: null,
      date: deposit.date,
      actor: null,
      reference: null,
      note: null,
      cancelReason: null,
      applied: minorText(allocated, scale),
      own: false,
    })
  }
  items.sort(
    (a, b) => String(b.date).localeCompare(String(a.date)) || String(a.id).localeCompare(String(b.id)),
  )
  return {
    items,
    sources,
    currency: order.currency,
    total: order.amountTotal,
    state: order.state,
    received: minorText(received, scale),
    applied: minorText(applied, scale),
    unapplied: minorText(received > applied ? received - applied : 0n, scale),
  }
}

export async function listPaymentsToReconcileHandler(ctx: Ctx, args: Row) {
  const P = ctx.table('sale.OrderPayment')
  const limit = Math.min(100, Math.max(1, Number(args.limit ?? 30)))
  const offset = Math.max(0, Number(args.offset ?? 0))
  const rows = await ctx.db.all(
    from(P)
      .where(
        eq(P.companyId, company(ctx)),
        eq(P.state, 'recorded'),
        ...(args.method ? [eq(P.method, String(args.method))] : []),
        ...(args.from ? [gte(P.date, String(args.from))] : []),
        ...(args.to ? [lte(P.date, String(args.to))] : []),
      )
      .orderBy(desc(P.date), desc(P.id))
      .limit(limit + 1)
      .offset(offset),
  )
  const page = rows.slice(0, limit)
  const orders = new Map(
    (
      await oursIn(
        ctx,
        'sale.Order',
        'id',
        page.map((row) => row.orderId),
      )
    ).map((order) => [order.id, order]),
  )
  const partners = await Promise.all(
    [...new Set([...orders.values()].map((order) => order.partnerId))].map(
      async (id) => (await ctx.db.select('partner.Partner', { id }))[0],
    ),
  )
  const partnerNames = new Map(partners.filter(Boolean).map((partner) => [partner!.id, partner!.name]))
  const actors = await actorNames(ctx, page)
  return {
    hasMore: rows.length > limit,
    items: page.map((row) => {
      const order = orders.get(row.orderId)
      return {
        id: row.id,
        orderId: row.orderId,
        orderName: order?.name,
        customer: partnerNames.get(order?.partnerId),
        method: row.method,
        currency: row.currency,
        amount: row.amount,
        reference: row.reference,
        date: row.date,
        actor: actors.get(row.actorId),
        kind: row.kind,
      }
    }),
  }
}
