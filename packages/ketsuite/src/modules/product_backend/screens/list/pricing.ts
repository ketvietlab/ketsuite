import { eq, from, inArray } from '@ketvietlab/ketjs'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { addDecimals } from '../../../account/money.ts'
import { round1 } from '../../money.ts'

export type Pricing = { cost: Map<string, number>; extra: Map<string, string> }

/** Variants by the template they belong to. */
export const byTemplate = (products: Row[]): Map<string, Row[]> => {
  const variantsOf = new Map<string, Row[]>()
  for (const product of products) {
    const list = variantsOf.get(String(product.templateId)) ?? []
    list.push(product)
    variantsOf.set(String(product.templateId), list)
  }
  return variantsOf
}

// Archived combinations do not sell; once every one is archived the default variant sells again.
export const selling = (variants: Row[]): Row[] =>
  variants.filter((variant) => String(variant.combinationKey ?? '') !== '' && variant.active !== false)

/**
 * What one product sells for: the variants that sell, each one's price and the lowest of
 * them, the list's From price. The page and the sort by price read it the same way.
 */
export const sellingPrices = (template: Row, variants: Row[], priced: Pricing) => {
  const fallback = variants.find((variant) => String(variant.combinationKey ?? '') === '')
  const sold = selling(variants)
  const sellers = sold.length ? sold : fallback ? [fallback] : []
  const prices = sellers.map((variant) => priceOf(template, variant, priced, sold.length > 0))
  const lowest = prices.reduce<string | null>(
    (low, price) => (low === null || Number(price) < Number(low) ? price : low),
    null,
  )
  return { fallback, sold, sellers, prices, lowest: lowest ?? String(template.listPrice ?? '0') }
}

/**
 * Value surcharges of the variants on the page and, for a viewer allowed money, their costs
 * (this company's), in a few reads rather than one per variant.
 */
export const pricing = async (
  ctx: Ctx,
  products: Row[],
  selling: (variants: Row[]) => Row[],
  money: boolean,
): Promise<Pricing> => {
  const ids = products.map((product) => String(product.id))
  const company = money ? ctx.scope.company : null
  const C = ctx.table('product.Cost')
  const V = ctx.table('product.ProductValue')
  const [costs, links] = await Promise.all([
    company && ids.length
      ? ctx.db.all(from(C).where(eq(C.companyId!, company), inArray(C.productId!, ids)))
      : [],
    ids.length
      ? ctx.db.all(
          from(V).where(
            inArray(
              V.productId!,
              selling(products).map((row) => String(row.id)),
            ),
          ),
        )
      : [],
  ])
  const valueIds = [...new Set(links.map((link) => String(link.templateAttributeValueId)))]
  const A = ctx.table('product.TemplateAttributeValue')
  const values = valueIds.length ? await ctx.db.all(from(A).where(inArray(A.id!, valueIds))) : []
  const surcharge = new Map(values.map((value) => [String(value.id), String(value.priceExtra ?? '0')]))
  const extra = new Map<string, string>()
  for (const link of links)
    extra.set(
      String(link.productId),
      addDecimals(
        extra.get(String(link.productId)) ?? '0',
        surcharge.get(String(link.templateAttributeValueId)) ?? '0',
      ),
    )
  return {
    cost: new Map(
      costs.flatMap((row) =>
        row.standardPrice == null ? [] : [[String(row.productId), Number(row.standardPrice)] as const],
      ),
    ),
    extra,
  }
}

/**
 * The page's margin (`productMargin`): over the selling variants whose cost is known, or
 * the default variant's when there are none; a price of zero has no margin, nor does a
 * product that is not sold.
 */

export const marginOf = (
  template: Row,
  variants: Row[],
  priced: Pricing,
  combinations: boolean,
): number | null => {
  if (template.saleOk === false) return null
  const pairs = variants.flatMap((variant) => {
    const cost = priced.cost.get(String(variant.id))
    if (cost === undefined) return []
    const price = Number(priceOf(template, variant, priced, combinations))
    return price > 0 ? [[price, cost] as const] : []
  })
  if (!pairs.length) return null
  const price = pairs.reduce((sum, [value]) => sum + value, 0) / pairs.length
  const cost = pairs.reduce((sum, [, value]) => sum + value, 0) / pairs.length
  return round1(((price - cost) / price) * 100)
}

/**
 * One variant's price before pricelists, as `variantSalePrice` reads it: its own price when
 * set, otherwise the list price plus the extras of its values (none for the default variant).
 */
const priceOf = (template: Row, variant: Row, priced: Pricing, combinations: boolean): string => {
  const own = variant.listPriceOverride
  if (own != null && String(own).trim() !== '') return String(own)
  const listPrice = String(template.listPrice ?? '0')
  const extra = combinations ? (priced.extra.get(String(variant.id)) ?? '0') : '0'
  return extra === '0' || Number(extra) === 0 ? listPrice : addDecimals(listPrice, extra)
}
