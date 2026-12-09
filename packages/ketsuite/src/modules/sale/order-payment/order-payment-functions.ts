import { defineFn, type FnSpec } from '@ketvietlab/ketjs'
import { reverseMoveFunction } from '../../account/functions/posting.ts'
import { COLLECTION_READ_EFFECTS } from '../collection/collections-functions.ts'
import { depositsFunctions } from '../invoice/deposits-functions.ts'
import {
  cancelOrderPaymentHandler,
  reconcileOrderPaymentHandler,
  rejectOrderPaymentHandler,
} from './lifecycle.ts'
import { getOrderPaymentsHandler, listPaymentsToReconcileHandler } from './queries.ts'
import { recordOrderPaymentHandler } from './receipts.ts'
import { approveOrderRefundHandler, requestOrderRefundHandler } from './refunds.ts'
import { PAYMENT_READ_EFFECTS, PAYMENT_WRITE_EFFECTS } from './shared.ts'

const EFFECTS = [
  ...new Set([
    ...PAYMENT_WRITE_EFFECTS,
    ...COLLECTION_READ_EFFECTS,
    ...depositsFunctions.applyDeposit!.effects!,
    'write:sale.OrderDeposit',
  ]),
]

const REVERSE_EFFECTS = [...new Set([...EFFECTS, ...reverseMoveFunction.effects!])]

export const orderPaymentFunctions: Record<string, FnSpec> = {
  getOrderPayments: defineFn({
    input: { orderId: 'id' },
    effects: [
      ...new Set([
        ...PAYMENT_READ_EFFECTS,
        ...depositsFunctions.applyDeposit!.effects!.filter((effect) => effect.startsWith('read:')),
        'read:user.User',
      ]),
    ],
    handler: getOrderPaymentsHandler,
  }),
  recordOrderPayment: defineFn({
    input: {
      id: 'id',
      orderId: 'id',
      kind: 'text',
      basis: 'text',
      value: 'decimal',
      method: 'text',
      date: 'date?',
      reference: 'text?',
      note: 'text?',
    },
    effects: EFFECTS,
    idempotent: true,
    handler: recordOrderPaymentHandler,
  }),
  requestOrderRefund: defineFn({
    input: { id: 'id', orderId: 'id', sourceId: 'id', amount: 'decimal', method: 'text?', reason: 'text' },
    effects: EFFECTS,
    idempotent: true,
    handler: requestOrderRefundHandler,
  }),
  approveOrderRefund: defineFn({
    input: { id: 'id' },
    effects: EFFECTS,
    idempotent: true,
    handler: approveOrderRefundHandler,
  }),
  listPaymentsToReconcile: defineFn({
    input: { method: 'text?', from: 'date?', to: 'date?', limit: 'int?', offset: 'int?' },
    effects: ['read:sale.OrderPayment', 'read:sale.Order', 'read:partner.Partner', 'read:user.User'],
    handler: listPaymentsToReconcileHandler,
  }),
  reconcileOrderPayment: defineFn({
    input: { id: 'id' },
    effects: PAYMENT_WRITE_EFFECTS,
    idempotent: true,
    handler: reconcileOrderPaymentHandler,
  }),
  cancelOrderPayment: defineFn({
    input: { id: 'id', reason: 'text' },
    effects: REVERSE_EFFECTS,
    idempotent: true,
    handler: cancelOrderPaymentHandler,
  }),
  rejectOrderPayment: defineFn({
    input: { id: 'id', reason: 'text' },
    effects: REVERSE_EFFECTS,
    idempotent: true,
    handler: rejectOrderPaymentHandler,
  }),
}
