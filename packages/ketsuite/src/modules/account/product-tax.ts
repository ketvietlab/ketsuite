import { deleteFrom, eq } from '@ketvietlab/ketjs'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { invalid } from './validation.ts'

const saleTax = async (ctx: Ctx, field: string, id: unknown) => {
  const tax = (await ctx.db.select('account.Tax', { id }))[0]
  if (!tax) return invalid(field, 'taxMissing')
  if (!['sale', 'none'].includes(String(tax.typeTaxUse)))
    return invalid(field, 'taxDirectionMismatch', { name: tax.name })
  return null
}

/**
 * A product's sales tax in the active company, and the tax an organisation is charged
 * instead where the law taxes by who buys (see buyer-tax.ts). `organisationTaxId` left
 * out keeps what is held; null clears it. A product with no sales tax keeps neither.
 */
export async function saveProductTax(ctx: Ctx, args: Row) {
  if (!(await ctx.db.select('product.Template', { id: args.templateId }))[0])
    return invalid('templateId', 'productMissing')
  const held = (await ctx.db.select('account.ProductTax', { templateId: args.templateId }))[0]
  const organisationTaxId = Object.hasOwn(args, 'organisationTaxId')
    ? args.organisationTaxId || null
    : (held?.organisationTaxId ?? null)
  if (!args.taxId) {
    if (Object.hasOwn(args, 'organisationTaxId') && args.organisationTaxId)
      return invalid('organisationTaxId', 'organisationTaxNeedsTax')
    if (held) {
      const ProductTax = ctx.table('account.ProductTax')
      await ctx.db.del(deleteFrom(ProductTax).where(eq(ProductTax.id, held.id)))
    }
    return { ok: true }
  }
  const refusal =
    (await saleTax(ctx, 'taxId', args.taxId)) ??
    (organisationTaxId ? await saleTax(ctx, 'organisationTaxId', organisationTaxId) : null)
  if (refusal) return refusal
  if (organisationTaxId && String(organisationTaxId) === String(args.taxId))
    return invalid('organisationTaxId', 'organisationTaxSame')
  if (held) {
    await ctx.db.update('account.ProductTax', { id: held.id }, { taxId: args.taxId, organisationTaxId })
    return { ok: true, id: held.id }
  }
  const id = `product-tax:${String(ctx.scope.company ?? '')}:${String(args.templateId)}`
  await ctx.db.insert('account.ProductTax', {
    id,
    templateId: args.templateId,
    taxId: args.taxId,
    organisationTaxId,
  })
  return { ok: true, id }
}
