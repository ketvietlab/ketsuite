import type { Translator } from '@ketvietlab/ketjs'
import type { FaifoTableRow } from 'faifo-design'
import type { RowListColumn } from '../../../../ui/client/row-list-island.tsx'
import { formatMoney } from '../../../../ui/index.ts'
import { labelOf } from '../shared.tsx'
import { INVOICE_STATUSES } from './paths.ts'
import type { PrintReport, SalesOrderRow } from './types.ts'

const INVOICE_TONES = {
  no: 'neutral',
  'to invoice': 'warning',
  upselling: 'neutral',
  invoiced: 'positive',
} as const

/** The columns the sales orders table draws; a header that sorts names its field. */
export const orderColumns = (_: Translator, printReport: PrintReport): RowListColumn[] => [
  {
    key: 'name',
    label: _('sale_backend.field.name'),
    priority: 'primary',
    width: 'wide',
    format: { kind: 'text', field: 'name' },
    sortKey: 'name',
  },
  {
    key: 'customer',
    label: _('sale_backend.field.customer'),
    priority: 'secondary',
    format: { kind: 'text', field: 'customer' },
  },
  {
    key: 'date',
    label: _('sale_backend.field.dateOrder'),
    format: { kind: 'text', field: 'date' },
    kind: 'date',
    sortKey: 'dateOrder',
  },
  {
    key: 'invoice',
    label: _('sale_backend.field.invoiceStatus'),
    format: {
      kind: 'status',
      field: 'invoice',
      tones: Object.fromEntries(
        INVOICE_STATUSES.map((status) => [
          status,
          { label: labelOf(_, 'invoiceStatus', status), tone: INVOICE_TONES[status] },
        ]),
      ),
    },
    kind: 'status',
  },
  {
    key: 'locked',
    label: _('sale_backend.field.locked'),
    format: {
      kind: 'status',
      field: 'locked',
      tones: {
        locked: { label: _('sale_backend.order.locked'), tone: 'warning' },
        unlocked: { label: _('sale_backend.order.unlocked'), tone: 'neutral' },
      },
    },
    kind: 'status',
  },
  {
    key: 'total',
    label: _('sale_backend.field.amountTotal'),
    format: { kind: 'text', field: 'total' },
    align: 'end',
    kind: 'currency',
    sortKey: 'amountTotal',
  },
  ...(printReport
    ? [
        {
          key: 'print',
          label: _('backend.print.label'),
          align: 'end' as const,
          format: { kind: 'link' as const, field: 'print', hrefField: 'printHref' },
        },
      ]
    : []),
]

/** One order as the table draws it: text already in the reader's language and currency. */
export const orderRow = (
  _: Translator,
  row: SalesOrderRow,
  detailSuffix: string,
  printReport: PrintReport,
): FaifoTableRow => ({
  id: String(row.id),
  name: String(row.name),
  customer: String(row.partnerName ?? row.partnerId),
  date: String(row.dateOrder).slice(0, 10),
  invoice: String(row.invoiceStatus),
  locked: row.locked ? 'locked' : 'unlocked',
  total: formatMoney(_, row.amountTotal, row.currency),
  ...(printReport
    ? {
        print: _('backend.print.label'),
        printHref: `/reports/${encodeURIComponent(printReport.id)}/${encodeURIComponent(String(row.id))}${detailSuffix}`,
      }
    : {}),
})
