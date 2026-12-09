import type { FnSpec } from '@ketvietlab/ketjs'
import { createInvoiceHandler, invoicesFunctions } from './functions/invoices.ts'
import { addMoveLineHandler, movesFunctions } from './functions/moves.ts'

/**
 * Public composition contract for a caller-owned transaction. Preserve every
 * effect and validate input as for the HTTP functions. The caller MUST throw on
 * an `ok: false` result so its enclosing transaction rolls back all documents.
 * Never invoke these specs outside ctx.tx; the ordinary account functions own
 * their transaction for standalone calls.
 */
export const accountDocumentFunctionSpecs: Record<string, FnSpec> = {
  createInvoice: {
    ...invoicesFunctions.createInvoice!,
    handler: (ctx, args) => createInvoiceHandler(ctx, args, { inTransaction: true }),
  },
  createMove: movesFunctions.createMove!,
  addMoveLine: {
    ...movesFunctions.addMoveLine!,
    handler: (ctx, args) => addMoveLineHandler(ctx, args, { inTransaction: true }),
  },
}
