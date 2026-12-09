import {
  lockSupplierTemplate,
  supplierIssue,
  supplierRowsKey,
  supplierRows,
  touchSupplierTemplate,
} from './product-supplier-policy.ts'
import type { Ctx } from '@ketvietlab/ketjs'
import { compareDecimals } from '../account/money.ts'
import { invalid, n, inUnit } from './functions/shared.ts'

/** Caller owns the transaction, including batch import rollback. */
export async function saveSupplierInfo(ctx: Ctx, args: Record<string, unknown>) {
  // The vendor first, then the product: the form reports its fields in that order.
  if (!(await ctx.db.select('partner.Partner', { id: args.partnerId }))[0])
    return invalid('partnerId', 'vendor does not exist')
  // This form names the product `productTemplateId`; the refusal must point at that field.
  const lockedTemplate = await lockSupplierTemplate(ctx, args.productTemplateId, 'productTemplateId')
  const held = (await ctx.db.select('purchase.SupplierInfo', { id: args.id }))[0]
  if (held && held.productTemplateId !== args.productTemplateId) return supplierIssue('ownership')
  if (!held && (await supplierRows(ctx, args.productTemplateId)).length >= 20) return supplierIssue('limit')

  const template = (await ctx.db.select('product.Template', { id: args.productTemplateId }))[0]
  if (!template) return invalid('productTemplateId', 'product template does not exist')
  if (args.productId) {
    const product = (await ctx.db.select('product.Product', { id: args.productId }))[0]
    if (!product || product.templateId !== args.productTemplateId)
      return invalid('productId', 'variant does not belong to the template')
  }
  if (!(await ctx.db.select('uom.Unit', { id: args.productUomId }))[0])
    return invalid('productUomId', 'unit of measure does not exist')
  // A price per kilogram for a product counted in pieces can never be
  // applied to an order line, so the row would sit in the pricelist and
  // silently match nothing.
  if ((await inUnit(ctx, 1, args.productUomId, template.uomId)) === null)
    return invalid('productUomId', 'unit does not measure the same thing as the product')
  if (
    n(args.minQty) < 0 ||
    compareDecimals(args.price, '0') < 0 ||
    compareDecimals(args.discount ?? '0', '0') < 0 ||
    compareDecimals(args.discount ?? '0', '100') > 0 ||
    n(args.delay) < 0 ||
    n(args.delay) > 365 ||
    [...String(args.productCode ?? '')].length > 40
  )
    return invalid('price', 'quantity, price, discount and lead time must be valid non-negative values')
  if (args.dateStart && args.dateEnd && String(args.dateEnd) < String(args.dateStart))
    return invalid('dateEnd', 'the validity period ends before it starts')
  const existing = (await ctx.db.select('purchase.SupplierInfo', { id: args.id }))[0]
  const values = {
    ...args,
    minQty: args.minQty ?? '0',
    discount: args.discount ?? '0',
    delay: args.delay ?? 1,
    sequence: args.sequence ?? 1,
  }
  const cs = ctx
    .change('purchase.SupplierInfo', values, existing ?? null)
    .cast([
      'id',
      'partnerId',
      'productTemplateId',
      'productId',
      'productUomId',
      'productName',
      'productCode',
      'minQty',
      'price',
      'discount',
      'delay',
      'sequence',
      'dateStart',
      'dateEnd',
    ])
    .required(['partnerId', 'productTemplateId', 'productUomId', 'price'])
  if (!cs.valid) return { ok: false, errors: cs.errors }
  await ctx.db.commit(cs, existing ? { id: args.id } : undefined)
  const after = (await ctx.db.select('purchase.SupplierInfo', { id: args.id }))[0]!
  if (supplierRowsKey(held ? [held] : []) !== supplierRowsKey([after]))
    await touchSupplierTemplate(ctx, lockedTemplate)
  return { ok: true, id: args.id }
}
