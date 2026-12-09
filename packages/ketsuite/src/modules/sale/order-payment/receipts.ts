import type { Ctx, Row } from '@ketvietlab/ketjs'
import { ledgerOf } from '../../account/ledger.ts'
import { compareDecimals, minorText, moneyMinor, percentOfMinor } from '../../account/money.ts'
import { collectionDay, collectionTotals } from '../collection/collections.ts'
import { invoiceLinesOf, now } from '../functions/shared.ts'
import { applyDepositHandler } from '../invoice/deposits-functions.ts'
import { resolvePaymentMethod } from '../payment-method/methods.ts'
import { ours, oursIn } from '../shared/scope.ts'
import {
  linkReceipt,
  paymentCommand,
  paymentError,
  paymentOrder,
  paymentText,
  postPayment,
  requestHash,
} from './shared.ts'

async function openInvoices(ctx: Ctx, order: Row, accountId: string) {
  const lines = await ours(ctx, 'sale.OrderLine', { orderId: order.id })
  const billed = await invoiceLinesOf(
    ctx,
    lines.map((line) => String(line.id)),
  )
  const invoices = (
    await oursIn(
      ctx,
      'account.Move',
      'id',
      billed.map((line) => line.moveId),
    )
  )
    .filter(
      (move) =>
        move.state === 'posted' &&
        move.moveType === 'out_invoice' &&
        !move.reversedById &&
        move.partnerId === order.partnerId &&
        move.currency === order.currency,
    )
    .sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id)))
  const counterparts = await oursIn(
    ctx,
    'account.MoveLine',
    'id',
    invoices.map((move) => `${String(move.id)}:counterpart`),
  )
  const byMove = new Map(counterparts.map((line) => [line.moveId, line]))
  return invoices.flatMap((move) => {
    const line = byMove.get(move.id)
    return line?.accountId === accountId && compareDecimals(line.amountResidual, '0') > 0 ? [line] : []
  })
}

export async function recordOrderPaymentHandler(ctx: Ctx, args: Row) {
  return paymentCommand(ctx, async (tx) => {
    const order = await paymentOrder(tx, args.orderId)
    if (!order) return paymentError('orderId', 'order')
    const { scale, currency } = await ledgerOf(tx)
    const kind = String(args.kind)
    if (kind !== 'deposit' && kind !== 'invoice') return paymentError('kind', 'kind')
    if (order.currency !== currency) return paymentError('amount', 'currency')
    const [existing] = await ours(tx, 'sale.OrderPayment', { id: args.id })
    const date = await collectionDay(tx, args.date || existing?.date)
    const reference = paymentText(args.reference)
    const note = paymentText(args.note)
    const total = moneyMinor(order.amountTotal, scale)
    const hash = requestHash(
      order.id,
      tx.actor,
      kind,
      args.basis,
      args.value,
      args.method,
      date,
      reference,
      note,
    )
    if (existing)
      return existing.requestHash === hash ? { ok: true, id: existing.id } : paymentError('id', 'reused')
    if (!['sent', 'sale'].includes(String(order.state)) || (kind === 'invoice' && order.state !== 'sale'))
      return paymentError('kind', 'state')
    if (args.basis !== 'amount' && args.basis !== 'percent') return paymentError('basis', 'basis')
    let amount: bigint
    try {
      if (
        args.basis === 'percent' &&
        (compareDecimals(args.value, '0') <= 0 || compareDecimals(args.value, '100') > 0)
      )
        return paymentError('value', 'percent')
      amount = args.basis === 'percent' ? percentOfMinor(total, args.value) : moneyMinor(args.value, scale)
    } catch {
      return paymentError('value', 'amount')
    }
    if (amount <= 0n) return paymentError('value', 'amount')
    if (args.method === 'transfer' && !reference) return paymentError('reference', 'reference')
    const target = await resolvePaymentMethod(tx, args.method)
    if (!target.ok) return invalidMethod(target.reason)
    const totals = await collectionTotals(tx, order)
    const refunds = await ours(tx, 'sale.OrderPayment', { orderId: order.id, approval: 'approved' })
    const refunded = refunds.reduce(
      (sum, refund) => (refund.state === 'cancelled' ? sum : sum + moneyMinor(refund.amount, scale)),
      0n,
    )
    if (amount + moneyMinor(totals.received, scale) + moneyMinor(totals.pending, scale) + refunded > total)
      return paymentError('value', 'exceeds')
    const invoices = kind === 'invoice' ? await openInvoices(tx, order, target.receivableAccountId) : []
    if (
      kind === 'invoice' &&
      amount > invoices.reduce((sum, line) => sum + moneyMinor(line.amountResidual, scale), 0n)
    )
      return paymentError('value', 'invoiceBalance')
    const row = {
      id: args.id,
      orderId: order.id,
      kind,
      state: 'recorded',
      method: args.method,
      amount: minorText(amount, scale),
      currency,
      date,
      reference: reference || null,
      note: note || null,
      actorId: tx.actor,
      requestHash: hash,
      createdAt: now(),
    }
    const posted = await postPayment(tx, order, row, target)
    if (posted.ok !== true) return remapAmount(posted)
    await linkReceipt(tx, order, posted.id)
    for (const line of invoices) {
      if (amount === 0n) break
      const result: Row = await applyDepositHandler(tx, {
        orderId: order.id,
        paymentId: posted.id,
        invoiceId: line.moveId,
      })
      if (result.ok !== true) return result
      amount -= moneyMinor(result.amount, scale)
    }
    await tx.db.insert('sale.OrderPayment', { ...row, paymentId: posted.id })
    return { ok: true, id: row.id }
  })
}

const invalidMethod = (reason: string) => ({
  ok: false,
  errors: [{ field: 'method', messageKey: `sale.error.paymentMethod.${reason}` }],
})

const remapAmount = (result: Row) => ({
  ...result,
  errors: Array.isArray(result.errors)
    ? result.errors.map((error: Row) => ({
        ...error,
        field: error.field === 'amount' ? 'value' : error.field,
      }))
    : result.errors,
})
