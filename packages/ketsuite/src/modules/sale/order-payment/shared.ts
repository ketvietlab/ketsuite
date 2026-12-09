import { createHash } from 'node:crypto'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { registerPaymentFunction } from '../../account/functions/payments.ts'
import { AccountingCommandRefused, joinAccountingTransaction } from '../../account/transaction-stages.ts'
import { AUTHORIZATION_READ_EFFECTS, effectiveFunctionKeys } from '../../user/authorization.ts'
import { collectionCommand } from '../collection/ledger.ts'
import { externalOrder, now } from '../functions/shared.ts'
import { ours } from '../shared/scope.ts'

export const paymentError = (field: string, key: string) => ({
  ok: false,
  errors: [{ field, messageKey: `sale.error.orderPayment.${key}` }],
})
export const paymentText = (value: unknown) => String(value ?? '').trim()
export const requestHash = (...values: unknown[]) =>
  createHash('sha256').update(JSON.stringify(values)).digest('hex')

export const PAYMENT_READ_EFFECTS = [
  ...AUTHORIZATION_READ_EFFECTS,
  'read:sale.Order',
  'read:sale.Team',
  'read:sale.OrderPayment',
]

export const PAYMENT_WRITE_EFFECTS = [
  ...PAYMENT_READ_EFFECTS,
  ...registerPaymentFunction.effects!,
  'read:sale.PaymentMethod',
  'read:account.Defaults',
  'read:sale.CollectionLock',
  'write:sale.CollectionLock',
  'write:sale.OrderPayment',
]

export async function canReconcilePayments(ctx: Ctx) {
  if (!ctx.actor) return false
  const keys = await effectiveFunctionKeys(ctx, ctx.actor)
  return keys === null || keys.includes('sale.listPaymentsToReconcile')
}

export async function canWorkOrder(ctx: Ctx, order: Row) {
  if (!ctx.actor) return false
  if (order.userId === ctx.actor) return true
  if (await canReconcilePayments(ctx)) return true
  if (!order.teamId) return false
  const [team] = await ours(ctx, 'sale.Team', { id: order.teamId })
  return team?.leaderId === ctx.actor
}

export async function paymentCommand(ctx: Ctx, body: (tx: Ctx) => Promise<Row>) {
  try {
    return await collectionCommand(ctx, (tx) => joinAccountingTransaction(tx, body))
  } catch (error) {
    if (error instanceof AccountingCommandRefused) return error.result as Row
    throw error
  }
}

export async function paymentOrder(ctx: Ctx, id: unknown) {
  const [order] = await ours(ctx, 'sale.Order', { id })
  return order && !externalOrder(order) && (await canWorkOrder(ctx, order)) ? order : undefined
}

export async function postPayment(
  ctx: Ctx,
  order: Row,
  receipt: Row,
  target: { journalId: string; receivableAccountId: string },
  outbound?: { amount: string },
) {
  const id = `sale-payment:${String(receipt.id)}`
  const date = String(receipt.date)
  const result = (await registerPaymentFunction.handler(ctx, {
    id,
    name: id,
    paymentType: outbound ? 'outbound' : 'inbound',
    partnerType: 'customer',
    partnerId: order.partnerId,
    journalId: target.journalId,
    destinationAccountId: target.receivableAccountId,
    amount: outbound?.amount ?? receipt.amount,
    date: `${date}T12:00:00.000Z`,
    accountingDate: date,
    memo: receipt.note,
    paymentReference: receipt.reference ?? order.name,
  })) as Row
  if (result.ok === true)
    await ctx.db.update('account.Move', { id: result.moveId }, { collectionOwned: true })
  return result
}

export async function linkReceipt(ctx: Ctx, order: Row, paymentId: unknown) {
  await ctx.db.insert('sale.OrderDeposit', {
    id: paymentId,
    orderId: order.id,
    paymentId,
    createdAt: now(),
  })
}
