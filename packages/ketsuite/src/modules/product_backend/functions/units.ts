import { defineFn } from '@ketvietlab/ketjs'
import { UNIT_CONTEXT_EFFECTS, unitContextHandler } from '../screens/units/context.ts'
import { UNIT_READ_EFFECTS, searchUnitsHandler } from '../screens/units/read.ts'

export const unitFunctions = {
  searchUnits: defineFn({
    input: { href: 'text?', q: 'text?', status: 'text?', kind: 'text?', page: 'int?', pageSize: 'int?' },
    output: {
      query: 'json',
      total: 'int',
      page: 'int',
      pages: 'int',
      rows: 'json',
      counts: 'json',
      isEmpty: 'bool',
    },
    effects: UNIT_READ_EFFECTS,
    handler: searchUnitsHandler,
  }),
  /**
   * A unit's record modal: the unit, the units it may count in, and what uses it. A new
   * unit (no `id`) needs the right to save one; an existing one, the right to list units.
   */
  unitContext: defineFn({
    input: { id: 'id?', locale: 'text?' },
    effects: UNIT_CONTEXT_EFFECTS,
    handler: unitContextHandler,
  }),
}
