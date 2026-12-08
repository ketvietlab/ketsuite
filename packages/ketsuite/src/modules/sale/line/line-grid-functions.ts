import { defineFn } from '@ketvietlab/ketjs'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { lineEditFunctions } from './line-edit-functions.ts'
import { linesFunctions } from './lines-functions.ts'
import { applyQuotationGrid } from './quotation-grid.ts'
import { updatePrices } from '../pricing/update-prices.ts'
import { setOrderBuyer } from '../order/order-buyer.ts'
import { BUYER_TAX_EFFECTS } from '../../account/buyer-tax.ts'
import { saleRecordResult } from '../order/record-result.ts'
import { DELIVERED_COST_EFFECTS } from '../delivery/delivered-cost.ts'

export async function applyLineGridHandler(ctx: Ctx, args: Row) {
  return applyQuotationGrid(ctx, args)
}

export async function setOrderBuyerHandler(ctx: Ctx, args: Row) {
  return saleRecordResult(await setOrderBuyer(ctx, args))
}

export async function updatePricesHandler(ctx: Ctx, args: Row) {
  return saleRecordResult(await updatePrices(ctx, args))
}

const GRID_EFFECTS = [
  ...new Set([
    ...linesFunctions.addLine!.effects!,
    ...lineEditFunctions.updateLine.effects!,
    'read:account.Move',
    ...DELIVERED_COST_EFFECTS,
  ]),
]

export const lineGridFunctions = {
  applyLineGrid: defineFn({
    input: { id: 'id', expectedRevision: 'int', changes: 'json' },
    output: { ok: 'bool', id: 'id?', revision: 'int?', errors: 'json?' },
    effects: GRID_EFFECTS,
    idempotent: true,
    agent: true,
    handler: applyLineGridHandler,
  }),
  // Reprice a quotation by its pricelist, optionally switching it first (D14).
  updatePrices: defineFn({
    input: { id: 'id', expectedRevision: 'int', pricelistId: 'id?' },
    output: { ok: 'bool', id: 'id?', revision: 'int?', errors: 'json?' },
    effects: [
      ...new Set([...GRID_EFFECTS, 'read:pricing.Pricelist', 'read:stock.Move', 'read:account.MoveLine']),
    ],
    idempotent: true,
    agent: true,
    handler: updatePricesHandler,
  }),
  // TT99 C22/C23: change a quotation's customer or invoice choice; its product taxes follow.
  setOrderBuyer: defineFn({
    input: { id: 'id', expectedRevision: 'int', partnerId: 'id?', invoiceToOrganisation: 'bool?' },
    output: { ok: 'bool', id: 'id?', revision: 'int?', duplicate: 'bool?', errors: 'json?' },
    effects: [
      ...new Set([
        ...GRID_EFFECTS,
        ...BUYER_TAX_EFFECTS,
        'read:partner.Partner',
        'read:stock.Move',
        'read:account.MoveLine',
      ]),
    ],
    idempotent: true,
    agent: true,
    handler: setOrderBuyerHandler,
  }),
}
