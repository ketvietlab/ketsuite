import type { Ctx, Row } from '@ketvietlab/ketjs'
import { reverseMoveFunction } from '../../account/functions/posting.ts'
import { now } from '../functions/shared.ts'
import { ours } from '../shared/scope.ts'
import { canReconcilePayments, canWorkOrder, paymentCommand, paymentError, paymentText } from './shared.ts'

export async function reconcileOrderPaymentHandler(ctx: Ctx, args: Row) {
  return paymentCommand(ctx, async (tx) => {
    const [row] = await ours(tx, 'sale.OrderPayment', { id: args.id })
    if (!row) return paymentError('id', 'missing')
    if (row.state === 'reconciled') return { ok: true, id: row.id }
    if (row.state !== 'recorded' || row.approval === 'pending') return paymentError('id', 'transition')
    await tx.db.update(
      'sale.OrderPayment',
      { id: row.id },
      {
        state: 'reconciled',
        reconciledBy: tx.actor,
        reconciledAt: now(),
      },
    )
    return { ok: true, id: row.id }
  })
}

export async function cancelOrderPaymentHandler(ctx: Ctx, args: Row) {
  return cancel(ctx, args, false)
}

export async function rejectOrderPaymentHandler(ctx: Ctx, args: Row) {
  return cancel(ctx, args, true)
}

async function cancel(ctx: Ctx, args: Row, reject: boolean) {
  return paymentCommand(ctx, async (tx) => {
    const [row] = await ours(tx, 'sale.OrderPayment', { id: args.id })
    if (!row) return paymentError('id', 'missing')
    if (reject) {
      if (!(await canReconcilePayments(tx))) return paymentError('id', 'missing')
    } else {
      const [order] = await ours(tx, 'sale.Order', { id: row.orderId })
      if (!order || row.actorId !== tx.actor || !(await canWorkOrder(tx, order)))
        return paymentError('id', 'missing')
    }
    if (row.state === 'cancelled') return { ok: true, id: row.id }
    if (row.state !== 'recorded' && (reject || row.state !== 'requested'))
      return paymentError('id', 'transition')
    const reason = paymentText(args.reason)
    if (!reason) return paymentError('reason', 'reason')
    const refunds = await ours(tx, 'sale.OrderPayment', { sourceId: row.paymentId ?? row.id })
    if (refunds.some((refund) => refund.state !== 'cancelled')) return paymentError('id', 'linkedRefund')
    if (row.paymentId) {
      const [payment] = await ours(tx, 'account.Payment', { id: row.paymentId })
      if (!payment) return paymentError('id', 'missing')
      if (payment.state !== 'reversed') {
        const reversal = (await reverseMoveFunction.handler(tx, {
          id: payment.moveId,
          reversalId: `sale-payment:${String(row.id)}:cancel`,
          reason,
        })) as Row
        if (reversal.ok !== true) return reversal
        await tx.db.update('account.Move', { id: reversal.reversalId }, { collectionOwned: true })
      }
    }
    await tx.db.update(
      'sale.OrderPayment',
      { id: row.id },
      {
        state: 'cancelled',
        cancelledBy: tx.actor,
        cancelledAt: now(),
        cancelReason: reason,
      },
    )
    return { ok: true, id: row.id }
  })
}
