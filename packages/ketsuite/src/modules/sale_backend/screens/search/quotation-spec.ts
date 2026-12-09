// What the search-filter bar offers on the quotations list: its states as presets.
import { defineRowList } from '../../../backend/row-list.ts'
import { SALES_REFERENCES } from './references.ts'

const QUOTATION_STATES = ['draft', 'sent', 'cancel'] as const

export const quotationListSearch = defineRowList({
  key: 'sale.quotations',
  // A tag's name finds the quotations that carry it (D15), a team's name those in it (D16).
  searchable: [{ key: 'name' }, { key: 'partnerName' }, { key: 'tagNames' }, { key: 'teamName' }],
  filterable: [
    { key: 'name', label: 'sale_backend.field.name', type: 'text' },
    { key: 'partnerName', label: 'sale_backend.field.customerName', type: 'text' },
    { key: 'dateOrder', label: 'sale_backend.field.dateOrder', type: 'datetime' },
    { key: 'validityDate', label: 'sale_backend.field.validityDate', type: 'date' },
    { key: 'state', label: 'sale_backend.field.state', type: 'selection', choices: QUOTATION_STATES },
    { key: 'amountTotal', label: 'sale_backend.field.amountTotal', type: 'number' },
    ...SALES_REFERENCES,
  ],
  groupable: [
    { key: 'state', label: 'sale_backend.field.state' },
    { key: 'partnerName', label: 'sale_backend.field.customer' },
    { key: 'dateOrder', label: 'sale_backend.field.dateOrder', intervals: ['day', 'week', 'month'] },
  ],
  sortable: [
    { key: 'name', label: 'sale_backend.field.name' },
    { key: 'dateOrder', label: 'sale_backend.field.dateOrder' },
    { key: 'validityDate', label: 'sale_backend.field.validityDate' },
    { key: 'amountTotal', label: 'sale_backend.field.amountTotal' },
  ],
  presets: QUOTATION_STATES.map((state) => ({
    key: state,
    label: `sale_backend.state.${state}`,
    group: 'state',
    match: (row: Record<string, unknown>) => row.state === state,
  })),
  defaultSort: [{ key: 'dateOrder', dir: 'desc' }],
})
