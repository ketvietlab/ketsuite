import type { Ctx, Row } from '@ketvietlab/ketjs'
import { reconcileFunction } from '../../account/functions/payments.ts'
import { ledgerOf } from '../../account/ledger.ts'
import { companyCivilDate } from '../../company/civil-date.ts'
import { minorText, moneyMinor } from '../../account/money.ts'
import { now } from '../functions/shared.ts'
import { resolvePaymentMethod } from '../payment-method/methods.ts'
import { ours } from '../shared/scope.ts'
import {
  paymentCommand,
  paymentError,
  paymentOrder,
  paymentText,
  postPayment,
  requestHash,
} from './shared.ts'

export async function refundableSource(ctx: Ctx, orderId: unknown, paymentId: unknown) {
  const [link] = await ours(ctx, 'sale.OrderDeposit', { orderId, paymentId })
  if (!link) return undefined
  const [payment] = await ours(ctx, 'account.Payment', { id: link.paymentId })
  if (payment?.paymentType !== 'inbound' || payment.state === 'reversed') return undefined
  const [receipt] = await ours(ctx, 'sale.OrderPayment', { orderId, paymentId })
  const [move] = await ours(ctx, 'account.Move', { id: payment.moveId })
  if (
    move?.state !== 'posted' ||
    move.reversedById ||
    (receipt ? !['recorded', 'reconciled'].includes(String(receipt.state)) : move.collectionOwned)
  )
    return undefined
  return { payment, receipt }
}

export async function availableRefund(ctx: Ctx, source: Row, scale: number, except?: unknown) {
  const refunds = await ours(ctx, 'sale.OrderPayment', { sourceId: source.id })
  return refunds.reduce(
    (left, row) =>
      row.state === 'cancelled' || row.id === except ? left : left + moneyMinor(row.amount, scale),
    moneyMinor(source.amount, scale),
  )
}

export async function requestOrderRefundHandler(ctx: Ctx, args: Row) {
  return paymentCommand(ctx, async (tx) => {
    const order = await paymentOrder(tx, args.orderId)
    if (!order) return paymentError('orderId', 'order')
    const { currency, scale } = await ledgerOf(tx)
    if (order.currency !== currency) return paymentError('amount', 'currency')
    const source = await refundableSource(tx, order.id, args.sourceId)
    if (!source || source.payment.currency !== currency) return paymentError('sourceId', 'source')
    const method = args.method || source.receipt?.method
    const note = paymentText(args.reason)
    const hash = requestHash(order.id, tx.actor, source.payment.id, args.amount, method, note)
    const [existing] = await ours(tx, 'sale.OrderPayment', { id: args.id })
    if (existing)
      return existing.requestHash === hash ? { ok: true, id: existing.id } : paymentError('id', 'reused')
    const amount = moneyMinor(args.amount, scale)
    if (amount <= 0n) return paymentError('amount', 'amount')
    if (amount > (await availableRefund(tx, source.payment, scale)))
      return paymentError('amount', 'refundLimit')
    if (!note) return paymentError('reason', 'reason')
    const target = await resolvePaymentMethod(tx, method)
    if (!target.ok)
      return {
        ok: false,
        errors: [{ field: 'method', messageKey: `sale.error.paymentMethod.${target.reason}` }],
      }
    await tx.db.insert('sale.OrderPayment', {
      id: args.id,
      orderId: order.id,
      kind: 'refund',
      state: 'requested',
      approval: 'pending',
      sourceId: source.payment.id,
      method,
      amount: minorText(-amount, scale),
      currency,
      date: await companyCivilDate(tx),
      reference: source.receipt?.reference ?? null,
      note,
      actorId: tx.actor,
      requestHash: hash,
      createdAt: now(),
    })
    return { ok: true, id: args.id }
  })
}

export async function approveOrderRefundHandler(ctx: Ctx, args: Row) {
  return paymentCommand(ctx, async (tx) => {
    const [row] = await ours(tx, 'sale.OrderPayment', { id: args.id })
    const order = row ? await paymentOrder(tx, row.orderId) : undefined
    if (!row || !order) return paymentError('id', 'missing')
    if (row.kind !== 'refund' || row.actorId === tx.actor) return paymentError('id', 'approval')
    if (row.approval === 'approved' && row.state !== 'cancelled') return { ok: true, id: row.id }
    if (row.state !== 'requested' || row.approval !== 'pending') return paymentError('id', 'transition')
    const { currency, scale } = await ledgerOf(tx)
    if (row.currency !== currency) return paymentError('amount', 'currency')
    const source = await refundableSource(tx, order.id, row.sourceId)
    if (!source || source.payment.currency !== currency) return paymentError('sourceId', 'source')
    const amount = -moneyMinor(row.amount, scale)
    if (amount > (await availableRefund(tx, source.payment, scale, row.id)))
      return paymentError('amount', 'refundLimit')
    const target = await resolvePaymentMethod(tx, row.method)
    if (!target.ok)
      return {
        ok: false,
        errors: [{ field: 'method', messageKey: `sale.error.paymentMethod.${target.reason}` }],
      }
    const date = await companyCivilDate(tx)
    const [credit] = await ours(tx, 'account.MoveLine', {
      id: `${String(source.payment.moveId)}:counterpart`,
    })
    if (!credit || credit.accountId !== source.payment.destinationAccountId)
      return paymentError('sourceId', 'source')
    const posted = await postPayment(
      tx,
      order,
      { ...row, date },
      {
        journalId: target.journalId,
        // A later company default does not change where the original credit was booked.
        receivableAccountId: String(source.payment.destinationAccountId),
      },
      { amount: minorText(amount, scale) },
    )
    if (posted.ok !== true) return posted
    // Unspent deposit credit is released here. The balance of a refund on an already
    // applied receipt remains a debit on the same customer account.
    const held = moneyMinor(credit.amountResidual, scale)
    if (held > 0n) {
      const result = (await reconcileFunction.handler(tx, {
        id: `sale-payment:${String(row.id)}:refund`,
        debitMoveId: `${String(posted.moveId)}:counterpart`,
        creditMoveId: credit.id,
        amount: minorText(amount < held ? amount : held, scale),
        date: `${date}T12:00:00.000Z`,
      })) as Row
      if (result.ok !== true) return result
    }
    await tx.db.update(
      'sale.OrderPayment',
      { id: row.id },
      {
        paymentId: posted.id,
        state: 'recorded',
        approval: 'approved',
        date,
        decidedBy: tx.actor,
        decidedAt: now(),
      },
    )
    return { ok: true, id: row.id }
  })
}
