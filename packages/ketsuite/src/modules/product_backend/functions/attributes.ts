import { defineFn } from '@ketvietlab/ketjs'
import { ATTRIBUTE_READ_EFFECTS, searchAttributesHandler } from '../screens/attributes/read.ts'

export const attributeFunctions = {
  searchAttributes: defineFn({
    input: { href: 'text?', pageSize: 'int?', q: 'text?', page: 'int?' },
    output: {
      query: 'json',
      rows: 'json',
      total: 'int',
      page: 'int',
      pages: 'int',
      counts: 'json',
      isEmpty: 'bool',
      previous: 'text?',
      next: 'text?',
    },
    effects: ATTRIBUTE_READ_EFFECTS,
    handler: searchAttributesHandler,
  }),
}
