import type { Translator } from '@ketvietlab/ketjs'
import type { FaifoTableColumn, FaifoTableRow } from 'faifo-design'
import type { RowListColumn } from '../../../../ui/client/row-list-island.tsx'
import { formatMoney } from '../../../../ui/index.ts'
import { labelOf } from '../shared.tsx'
import { QUOTATION_STATES } from './paths.ts'
import type { PrintReport, QuotationRow } from './types.ts'

const STATE_TONES = { draft: 'neutral', sent: 'info', cancel: 'danger' } as const

/** The columns the quotations table draws; a header that sorts names its field. */
export const quotationColumns = (_: Translator, printReport: PrintReport): RowListColumn[] => [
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
    key: 'validity',
    label: _('sale_backend.field.validityDate'),
    format: { kind: 'text', field: 'validity' },
    kind: 'date',
    sortKey: 'validityDate',
  },
  {
    key: 'state',
    label: _('sale_backend.field.state'),
    format: {
      kind: 'status',
      field: 'state',
      tones: Object.fromEntries(
        QUOTATION_STATES.map((state) => [
          state,
          { label: labelOf(_, 'state', state), tone: STATE_TONES[state] },
        ]),
      ),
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
        } satisfies FaifoTableColumn,
      ]
    : []),
]

/** One quotation as the table draws it: text already in the reader's language and currency. */
export const quotationRow = (
  _: Translator,
  row: QuotationRow,
  detailSuffix: string,
  printReport: PrintReport,
): FaifoTableRow => ({
  id: String(row.id),
  name: String(row.name),
  customer: String(row.partnerName ?? row.partnerId),
  date: String(row.dateOrder).slice(0, 10),
  validity: row.validityDate ? String(row.validityDate).slice(0, 10) : '—',
  state: String(row.state),
  total: formatMoney(_, row.amountTotal, row.currency),
  ...(printReport
    ? {
        print: _('backend.print.label'),
        printHref: `/reports/${encodeURIComponent(printReport.id)}/${encodeURIComponent(String(row.id))}${detailSuffix}`,
      }
    : {}),
})
