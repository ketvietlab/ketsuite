import { asc, eq, from, inArray } from '@ketvietlab/ketjs'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { categoryPaths } from '../../../product/category/tree.ts'
import { byTemplate, marginOf, pricing, selling, sellingPrices } from './pricing.ts'
import type { ProductListRow } from './types.ts'

const round = (value: number): number => Math.round(value * 1000) / 1000
const text = (value: unknown): string | null => (value == null || value === '' ? null : String(value))

/** One page of templates as list rows: names for the references, the image, the price and margin. */
export const decorateRows = async (
  ctx: Ctx,
  templates: Row[],
  money: boolean,
  availability: Map<string, number> | null,
): Promise<ProductListRow[]> => {
  if (!templates.length) return []
  const ids = templates.map((row) => String(row.id))
  const P = ctx.table('product.Product')
  const M = ctx.table('product_media.Media')
  const categoryIds = [
    ...new Set(templates.flatMap((row) => (row.categoryId ? [String(row.categoryId)] : []))),
  ]
  const unitIds = [...new Set(templates.flatMap((row) => (row.uomId ? [String(row.uomId)] : [])))]
  const Category = ctx.table('product.Category')
  const Unit = ctx.table('uom.Unit')
  const [products, media, categories, units] = await Promise.all([
    ctx.db.all(from(P).where(inArray(P.templateId!, ids))),
    ctx.db.all(
      from(M).where(eq(M.primary!, true), inArray(M.templateId!, ids)).orderBy(asc(M.sequence!), asc(M.id!)),
    ),
    // The whole tree: a category reads by its full name, its parents' names first.
    categoryIds.length ? ctx.db.all(from(Category)) : [],
    unitIds.length ? ctx.db.all(from(Unit).where(inArray(Unit.id!, unitIds))) : [],
  ])
  const names = (rows: Row[]) => new Map(rows.map((row) => [String(row.id), String(row.name)]))
  const [categoryName, unitName] = [categoryPaths(categories), names(units)]
  const image = new Map<string, string>()
  for (const row of media)
    if (!image.has(String(row.templateId))) image.set(String(row.templateId), String(row.attachmentId))
  const variantsOf = byTemplate(products)
  const priced = await pricing(ctx, products, selling, money)
  return templates.map((template) => {
    const id = String(template.id)
    const variants = variantsOf.get(id) ?? []
    const { fallback, sold, sellers, prices, lowest } = sellingPrices(template, variants, priced)
    // The original SKU keeps the product's code when it becomes the first combination.
    const base = text(template.variantCodeBase)
    const code =
      text(fallback?.defaultCode) ??
      (base && variants.some((variant) => text(variant.defaultCode) === base) ? base : null) ??
      text(
        [...variants]
          .sort((a, b) => String(a.id).localeCompare(String(b.id)))
          .find((variant) => text(variant.defaultCode))?.defaultCode,
      )
    return {
      id,
      name: String(template.name ?? ''),
      type: String(template.type ?? 'goods'),
      code,
      categoryId: text(template.categoryId),
      category: template.categoryId
        ? (categoryName.get(String(template.categoryId)) ?? String(template.categoryId))
        : null,
      uomId: text(template.uomId),
      unit: template.uomId ? (unitName.get(String(template.uomId)) ?? String(template.uomId)) : null,
      listPrice: String(template.listPrice ?? '0'),
      fromPrice: lowest,
      priceVaries: new Set(prices.map(Number)).size > 1,
      saleOk: template.saleOk !== false,
      purchaseOk: template.purchaseOk !== false,
      active: template.active !== false,
      variants: sold.length,
      image: image.get(id) ?? null,
      margin: money ? marginOf(template, sellers, priced, sold.length > 0) : null,
      available: availability?.has(id) ? round(availability.get(id)!) : null,
    }
  })
}
