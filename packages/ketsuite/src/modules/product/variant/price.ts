import { lockVariantTemplate } from './lifecycle.ts'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { addDecimals, compareDecimals } from '../../account/money.ts'

/** Effects a reader of `variantSalePrice` declares. */
export const VARIANT_PRICE_EFFECTS = [
  'read:product.ProductValue',
  'read:product.TemplateAttributeValue',
  'read:product.TemplateAttributeLine',
]

/**
 * What one variant sells for before any pricelist (P3/P28): its own price when set,
 * otherwise the template price. Legacy extras are consumed only by the explicit migration.
 */
export async function variantSalePrice(_ctx: Ctx, product: Row, template: Row): Promise<string> {
  if (product.listPriceOverride != null && String(product.listPriceOverride).trim() !== '')
    return String(product.listPriceOverride)
  return String(template.listPrice ?? '0')
}

/** Legacy extras for the explicit data migration; never used by live pricing. */
export async function variantPriceExtras(ctx: Ctx, product: Row, template: Row): Promise<string> {
  let extras = '0'
  const links = await ctx.db.select('product.ProductValue', { productId: product.id })
  const valueIds = new Set(links.map((link) => String(link.templateAttributeValueId)))
  // A variant written before value links existed is still known by its combination.
  const combination = /^(manual|archived|pending):/.test(String(product.combinationKey ?? ''))
    ? []
    : String(product.combinationKey ?? '')
        .split(',')
        .filter(Boolean)
  if (!valueIds.size && !combination.length) return extras
  const wanted = new Set(combination)
  for (const line of await ctx.db.select('product.TemplateAttributeLine', { templateId: template.id }))
    for (const value of await ctx.db.select('product.TemplateAttributeValue', { lineId: line.id })) {
      const linked = valueIds.size ? valueIds.has(String(value.id)) : wanted.has(String(value.valueId))
      if (linked && value.priceExtra != null) extras = addDecimals(extras, value.priceExtra)
    }
  return extras
}

/** Operator-owned data migration in the selected company; run before switching price readers.
 * Existing explicit prices win. Clearing consumed extras makes retries safe, including
 * a later deliberate reset to the template price. No schema change is required.
 */
export async function migrateVariantOwnPrices(ctx: Ctx) {
  if (!ctx.scope.company) throw new Error('Select a company before migrating variant prices')
  return ctx.tx(async (tx) => {
    let migrated = 0
    for (const template of await tx.db.select('product.Template')) {
      await lockVariantTemplate(tx, String(template.id))
      for (const product of await tx.db.select('product.Product', { templateId: template.id })) {
        const extras = await variantPriceExtras(tx, product, template)
        if (product.listPriceOverride == null && compareDecimals(extras, '0') !== 0) {
          await tx.db.update(
            'product.Product',
            { id: product.id },
            {
              listPriceOverride: addDecimals(String(template.listPrice ?? '0'), extras),
            },
          )
          migrated++
        }
      }
      for (const line of await tx.db.select('product.TemplateAttributeLine', { templateId: template.id }))
        await tx.db.update('product.TemplateAttributeValue', { lineId: line.id }, { priceExtra: '0' })
    }
    return { migrated }
  })
}
