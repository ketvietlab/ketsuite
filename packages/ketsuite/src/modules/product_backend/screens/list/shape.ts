import { inArray } from '@ketvietlab/ketjs'
import type { ListSearchSpec, Table } from '@ketvietlab/ketjs'
import { productListSearch } from '../../../product/search/search.ts'
import { AUTHORIZATION_EFFECTS } from '../../../user/authorization.ts'

/** What the read reads, for the function that declares it. */
export const PRODUCT_LIST_EFFECTS = [
  ...AUTHORIZATION_EFFECTS.filter((effect) => !effect.startsWith('write:')),
  'read:product.Template',
  'read:product.Product',
  'read:product.ProductUom',
  'read:product.Category',
  'read:product.Tag',
  'read:product.TemplateTag',
  'read:product.Cost',
  'read:product.ProductValue',
  'read:product.TemplateAttributeValue',
  'read:uom.Unit',
  'read:product_media.Media',
  'read:backend.SavedSearch',
] as const

/** The answer's schema, as the function transport and the staff contract describe it. */
export const PRODUCT_LIST_OUTPUT = {
  query: 'json',
  href: 'text',
  total: 'int',
  page: 'int',
  pages: 'int',
  pageSize: 'int',
  rows: 'json',
  groups: 'json?',
  counts: 'json',
  isEmpty: 'bool',
  sort: 'json',
  previous: 'text?',
  next: 'text?',
  favorites: 'json',
  tags: 'json',
  money: 'bool',
  stock: 'bool',
} as const

/**
 * The list's shape: the catalogue's own search, plus what stock adds when this read
 * answers with it. `outOfStock` holds the templates that preset keeps; the shape only
 * parses and validates, so an empty list is fine for that.
 */
export const productListShape = (
  T: Table,
  stock: boolean,
  outOfStock: readonly string[] = [],
): ListSearchSpec => {
  const domain = productListSearch(T)
  const base = {
    ...domain,
    filterable: [
      ...(domain.filterable ?? []),
      { key: 'tagId', label: 'Tags', col: T.id!, type: 'reference' as const },
    ],
  }
  if (!stock) return base
  return {
    ...base,
    // Sorted in memory: the figure is not a column. The column here is never compiled.
    sortable: [...(base.sortable ?? []), { key: 'available', label: 'Available', col: T.id! }],
    presets: [
      ...(base.presets ?? []),
      { key: 'outOfStock', label: 'Out of stock', group: 'stock', expr: inArray(T.id!, [...outOfStock]) },
    ],
  }
}
