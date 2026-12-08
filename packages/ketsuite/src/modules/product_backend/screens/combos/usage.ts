// What the combos and their products look like to the reads: every combo with its items,
// the active products that use each one, and the SKUs a combo may offer.

import type { Ctx } from '@ketvietlab/ketjs'

export const COMBO_READ_EFFECTS = [
  'read:product.Combo',
  'read:product.ComboItem',
  'read:product.TemplateCombo',
  'read:product.Template',
  'read:product.Product',
]
export const text = (value: unknown) => String(value ?? '')

export async function comboData(ctx: Ctx) {
  const [combos, assignments, products, items, skus] = await Promise.all([
    ctx.db.select('product.Combo'),
    ctx.db.select('product.TemplateCombo'),
    ctx.db.select('product.Template'),
    ctx.db.select('product.ComboItem'),
    ctx.db.select('product.Product'),
  ])
  const productsByCombo = new Map<string, Set<string>>()
  for (const link of assignments) {
    const ids = productsByCombo.get(text(link.comboId)) ?? new Set<string>()
    ids.add(text(link.templateId))
    productsByCombo.set(text(link.comboId), ids)
  }
  const usage = (id: string) => {
    const names = products
      .filter((row) => row.active !== false && productsByCombo.get(id)?.has(text(row.id)))
      .map((row) => text(row.name))
      .sort((a, b) => a.localeCompare(b, 'vi'))
    return { products: names.length, names }
  }
  return { combos, usage, products, items, skus }
}
