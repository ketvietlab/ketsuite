// What the search-filter bar offers on the sales orders list: invoice status and lock as presets.
import { defineRowList } from '../../../backend/row-list.ts'
import { SALES_REFERENCES } from './references.ts'

const INVOICE_STATUSES = ['no', 'to invoice', 'upselling', 'invoiced'] as const

export const saleOrderListSearch = defineRowList({
  key: 'sale.orders',
  searchable: [{ key: 'name' }, { key: 'partnerName' }],
  filterable: [
    { key: 'name', label: 'sale_backend.field.name', type: 'text' },
    { key: 'partnerName', label: 'sale_backend.field.customerName', type: 'text' },
    { key: 'dateOrder', label: 'sale_backend.field.dateOrder', type: 'datetime' },
    {
      key: 'invoiceStatus',
      label: 'sale_backend.field.invoiceStatus',
      type: 'selection',
      choices: INVOICE_STATUSES,
    },
    { key: 'locked', label: 'sale_backend.field.locked', type: 'boolean' },
    { key: 'amountTotal', label: 'sale_backend.field.amountTotal', type: 'number' },
    ...SALES_REFERENCES,
    // Orders with a line for the product, any of its variants (D19).
    {
      key: 'templateId',
      label: 'sale_backend.field.product',
      type: 'reference',
      operators: ['equals', 'anyOf'],
    },
  ],
  groupable: [
    { key: 'invoiceStatus', label: 'sale_backend.field.invoiceStatus' },
    { key: 'partnerName', label: 'sale_backend.field.customer' },
    { key: 'dateOrder', label: 'sale_backend.field.dateOrder', intervals: ['day', 'week', 'month'] },
  ],
  sortable: [
    { key: 'name', label: 'sale_backend.field.name' },
    { key: 'dateOrder', label: 'sale_backend.field.dateOrder' },
    { key: 'amountTotal', label: 'sale_backend.field.amountTotal' },
  ],
  presets: [
    ...INVOICE_STATUSES.map((status) => ({
      key: status,
      label: `sale_backend.invoiceStatus.${status}`,
      group: 'invoiceStatus',
      match: (row: Record<string, unknown>) => row.invoiceStatus === status,
    })),
    {
      key: 'locked',
      label: 'sale_backend.order.locked',
      group: 'locked',
      match: (row) => row.locked === true,
    },
    {
      key: 'unlocked',
      label: 'sale_backend.order.unlocked',
      group: 'locked',
      match: (row) => row.locked !== true,
    },
  ],
  defaultSort: [{ key: 'dateOrder', dir: 'desc' }],
})
