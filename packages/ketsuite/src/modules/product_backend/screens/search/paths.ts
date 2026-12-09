// The address, the page size and the kinds of record the catalogue search reads, in one place.

export const SEARCH_PATH = '/admin/product/search'
/** The paged read behind the list; the page and the browser both read it. */
export const SEARCH_READ_FN = 'product_backend.searchCatalogue'
export const SEARCH_PAGE_SIZE = 25
export const SEARCH_KINDS = [
  'template',
  'variant',
  'attribute',
  'unit',
  'category',
  'tag',
  'combo',
  'import',
] as const
