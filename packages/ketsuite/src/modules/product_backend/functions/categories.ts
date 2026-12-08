import { defineFn } from '@ketvietlab/ketjs'
import { categoryContextHandler, CATEGORY_CONTEXT_EFFECTS } from '../screens/categories/context.ts'
import { CATEGORY_READ_EFFECTS, searchCategoriesHandler } from '../screens/categories/read.ts'
export const categoryFunctions = {
  searchCategories: defineFn({
    input: { href: 'text?', pageSize: 'int?', q: 'text?', page: 'int?' },
    output: {
      query: 'json',
      rows: 'json',
      total: 'int',
      page: 'int',
      pages: 'int',
      counts: 'json',
      isEmpty: 'bool',
    },
    effects: CATEGORY_READ_EFFECTS,
    handler: searchCategoriesHandler,
  }),
  categoryContext: defineFn({
    input: { id: 'id?', locale: 'text?' },
    effects: CATEGORY_CONTEXT_EFFECTS,
    handler: categoryContextHandler,
  }),
}
