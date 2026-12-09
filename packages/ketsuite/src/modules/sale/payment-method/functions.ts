import { defineFn } from '@ketvietlab/ketjs'
import type { Ctx, FnSpec, Row } from '@ketvietlab/ketjs'
import { saleRecordResult } from '../order/record-result.ts'
import { listPaymentMethods, savePaymentMethod } from './methods.ts'

const READ = [
  'read:sale.PaymentMethod',
  'read:account.Journal',
  'read:account.Account',
  'read:account.Defaults',
]

/** Which methods are ready: what a seller may know. */
export const listPaymentMethodsHandler = (ctx: Ctx) => listPaymentMethods(ctx, { detail: false })
/** The journal and account behind each method: accounting's. */
export const listPaymentMethodSetupHandler = (ctx: Ctx) => listPaymentMethods(ctx, { detail: true })
export const savePaymentMethodHandler = async (ctx: Ctx, args: Row) =>
  saleRecordResult(await savePaymentMethod(ctx, args))

export const paymentMethodFunctions: Record<string, FnSpec> = {
  listPaymentMethods: defineFn({
    input: {},
    effects: READ,
    agent: true,
    handler: listPaymentMethodsHandler,
  }),
  listPaymentMethodSetup: defineFn({
    input: {},
    effects: READ,
    agent: true,
    handler: listPaymentMethodSetupHandler,
  }),
  savePaymentMethod: defineFn({
    input: { method: 'text', journalId: 'id', expectedRevisionId: 'text?' },
    output: { ok: 'bool', id: 'text?', revisionId: 'text?', errors: 'json?' },
    effects: [...READ, 'write:sale.PaymentMethod'],
    idempotent: true,
    agent: true,
    handler: savePaymentMethodHandler,
  }),
}
