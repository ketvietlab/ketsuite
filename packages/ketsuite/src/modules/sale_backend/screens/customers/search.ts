// What the list's search bar and table say: the filter facets read from the address, and the
// labels of the table. Server only; the browser gets both inside the island props and the answers.

import type { Translator } from '@ketvietlab/ketjs'
import { searchFilterLabels } from '../../../backend/search-filter.ts'
import type { CustomerProps } from './types.ts'

export const FILTERS = ['mine', 'over'] as const
export const chosen = (url: URL) => FILTERS.filter((id) => url.searchParams.get(id) === '1')

export function searchConfig(url: URL, _: Translator): CustomerProps['search'] {
  const filters = FILTERS.map((id) => ({ id, label: _('sale_backend.customers.' + id), active: false }))
  const active: string[] = chosen(url)
  return {
    name: 'sale-customer-filter',
    query: url.searchParams.get('q') ?? '',
    presentation: 'expanded',
    applyOnInput: true,
    capabilities: { groupBy: false, favorites: false, customFilters: false },
    facets: filters
      .filter((item) => active.includes(item.id))
      .map((item) => ({ ...item, type: 'filter' as const })),
    filters: filters.map((item) => ({ ...item, active: active.includes(item.id) })),
    groupBy: [],
    favorites: [],
    customFilterFields: [],
    labels: searchFilterLabels(_, { searchPlaceholder: _('sale_backend.customers.title') }),
  }
}

export function listLabels(_: Translator): CustomerProps['labels'] {
  return {
    empty: _('sale_backend.customers.empty'),
    emptyHint: _('sale_backend.customers.emptyHint'),
    region: _('backend.table.results'),
    selectAll: _('backend.table.selectAll'),
    selectRow: _('backend.table.selectRow'),
    sortedAscending: _('backend.table.sortAscending'),
    sortedDescending: _('backend.table.sortDescending'),
    previousPage: _('backend.chrome.previous'),
    nextPage: _('backend.chrome.next'),
    loading: _('backend.relation.loading'),
    loadError: _('backend.error.failed.title'),
    retry: _('backend.relation.retry'),
    denied: _('backend.error.forbidden.title'),
    ...Object.fromEntries(
      [
        'title',
        'name',
        'kind',
        'phone',
        'salespersonName',
        'paymentTermName',
        'exposure',
        'creditLimit',
        'orderCount',
        'overBadge',
        'noMatches',
        'noMatchesHint',
        'offline',
      ].map((key) => [key, _('sale_backend.customers.' + key)]),
    ),
  }
}
