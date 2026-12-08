// What the categories and the things that use them look like to the reads: the tree, the
// accounts each category maps to, and the products, children and pricelists that depend on one.

import type { Ctx, Row } from '@ketvietlab/ketjs'
import { categoryDescendants } from '../../../product/category/tree.ts'
import { AUTHORIZATION_READ_EFFECTS } from '../../../user/authorization.ts'

export const CATEGORY_READ_EFFECTS = [
  'read:product.Category',
  'read:product.Template',
  'read:account.CategoryAccount',
  'read:account.Account',
  'read:pricing.Pricelist',
  'read:pricing.PricelistItem',
]
export const CATEGORY_CONTEXT_EFFECTS = [...CATEGORY_READ_EFFECTS, ...AUTHORIZATION_READ_EFFECTS]
export const text = (value: unknown) => (value == null ? '' : String(value))

export async function categoryData(ctx: Ctx) {
  const read = (key: string) => (ctx.manifest.models[key] ? ctx.db.select(key) : Promise.resolve([] as Row[]))
  const [categories, products, mappings, accounts, lists, rules] = await Promise.all([
    read('product.Category'),
    read('product.Template'),
    read('account.CategoryAccount'),
    read('account.Account'),
    read('pricing.Pricelist'),
    read('pricing.PricelistItem'),
  ])
  const byId = new Map(categories.map((row) => [text(row.id), row]))
  const mapping = new Map(mappings.map((row) => [text(row.categoryId), row]))
  const account = new Map(accounts.map((row) => [text(row.id), row]))
  const path = (id: unknown) => {
    const names: string[] = [],
      seen = new Set<string>()
    let current = byId.get(text(id))
    while (current && !seen.has(text(current.id))) {
      seen.add(text(current.id))
      names.unshift(text(current.name))
      current = byId.get(text(current.parentId))
    }
    return names.join(' / ')
  }
  const label = (id: unknown) => {
    const row = account.get(text(id))
    return row ? `${text(row.code)} · ${text(row.name)}` : text(id)
  }
  const inherited = (id: unknown, field: string) => {
    const seen = new Set<string>()
    while (id && !seen.has(text(id))) {
      seen.add(text(id))
      const value = mapping.get(text(id))?.[field]
      if (value) return label(value)
      id = byId.get(text(id))?.parentId
    }
    return ''
  }
  const usage = (id: string) => {
    const subtree = categoryDescendants(categories, [id])
    const usedLists = new Set(
      rules
        .filter((rule) => rule.appliedOn === '2_product_category' && subtree.has(text(rule.categoryId)))
        .map((rule) => text(rule.pricelistId)),
    )
    return {
      products: products.filter((row) => row.active !== false && subtree.has(text(row.categoryId))).length,
      children: categories
        .filter((row) => row.parentId === id && row.active !== false)
        .map((row) => path(row.id)),
      pricelists: lists
        .filter((row) => row.active !== false && usedLists.has(text(row.id)))
        .map((row) => text(row.name)),
    }
  }
  return { categories, accounts, byId, mapping, path, inherited, usage }
}
