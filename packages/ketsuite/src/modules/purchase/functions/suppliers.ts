import { SupplierRefused } from '../product-supplier-policy.ts'
import { saveSupplierInfo } from '../save-supplier-info.ts'
import { defineFn, type Ctx, type FnSpec } from '@ketvietlab/ketjs'
import { PURCHASE_METHODS } from '../types.ts'
import { invalid } from './shared.ts'
import {
  companyCalendar,
  SUPPLIER_VALIDITY_EFFECTS,
  supplierValidity,
  validityDay,
} from '../supplier-validity.ts'

/**
 * Each price also carries its validity in the company's calendar: `validFrom` and `validUntil`
 * (inclusive days, null when open) and `validity`, whether it applies now.
 */
export async function listSupplierInfoHandler(ctx: Ctx, args: Record<string, unknown>) {
  const calendar = await companyCalendar(ctx)
  const now = new Date()
  const rows = await ctx.db.select('purchase.SupplierInfo', {
    ...(args.partnerId ? { partnerId: args.partnerId } : {}),
    ...(args.productId ? { productId: args.productId } : {}),
  })
  return rows.map((row) => ({
    ...row,
    validFrom: validityDay(row.dateStart, calendar),
    validUntil: validityDay(row.dateEnd, calendar),
    validity: supplierValidity(row, now, calendar),
  }))
}

export async function saveSupplierInfoHandler(ctx: Ctx, args: Record<string, unknown>) {
  try {
    return await ctx.tx((tx) => saveSupplierInfo(tx, args))
  } catch (error) {
    if (error instanceof SupplierRefused) return error.result
    throw error
  }
}

export async function setPurchaseMethodHandler(ctx: Ctx, args: Record<string, unknown>) {
  if (!PURCHASE_METHODS.includes(args.purchaseMethod as never))
    return invalid('purchaseMethod', 'must be purchase or receive')
  if (!(await ctx.db.select('product.Template', { id: args.templateId }))[0])
    return invalid('templateId', 'product template does not exist')
  await ctx.db.update('product.Template', { id: args.templateId }, { purchaseMethod: args.purchaseMethod })
  return { ok: true, id: args.templateId }
}

export const suppliersFunctions: Record<string, FnSpec> = {
  listSupplierInfo: defineFn({
    input: { partnerId: 'id?', productId: 'id?' },
    effects: ['read:purchase.SupplierInfo', ...SUPPLIER_VALIDITY_EFFECTS],
    agent: true,
    handler: listSupplierInfoHandler,
  }),
  saveSupplierInfo: defineFn({
    input: {
      id: 'id',
      partnerId: 'id',
      productTemplateId: 'id',
      productId: 'id?',
      productUomId: 'id',
      productName: 'text?',
      productCode: 'text?',
      minQty: 'decimal?',
      price: 'decimal',
      discount: 'decimal?',
      delay: 'int?',
      sequence: 'int?',
      dateStart: 'datetime?',
      dateEnd: 'datetime?',
    },
    output: { ok: 'bool', id: 'id?', errors: 'json?' },
    effects: [
      'read:partner.Partner',
      'read:product.Template',
      'write:product.Template',
      'read:product.Product',
      'read:uom.Unit',
      'read:purchase.SupplierInfo',
      'write:purchase.SupplierInfo',
    ],
    idempotent: true,
    agent: true,
    handler: saveSupplierInfoHandler,
  }),
  setPurchaseMethod: defineFn({
    input: { templateId: 'id', purchaseMethod: 'text' },
    output: { ok: 'bool', id: 'id?', errors: 'json?' },
    effects: ['read:product.Template', 'write:product.Template'],
    idempotent: true,
    agent: true,
    handler: setPurchaseMethodHandler,
  }),
}
