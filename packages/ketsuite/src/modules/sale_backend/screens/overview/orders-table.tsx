import type { Translator } from '@ketvietlab/ketjs'
import { Link } from 'faifo-design'
import { badge, dataTable, type emptyState, formatMoney } from '../../../../ui/client/kit.ts'
import type { Column } from '../../../../ui/client/kit.ts'
import type { OverviewOrder } from './types.ts'

const invoiceTone = (status: unknown) =>
  status === 'to invoice' ? 'warning' : status === 'invoiced' ? 'positive' : 'neutral'

/** A code in the reader's language; the code itself reads when no message names it. */
const invoiceLabel = (_: Translator, status: unknown) => {
  const key = `sale_backend.invoiceStatus.${String(status ?? '')}`
  return _.resolves(key) ? _(key) : String(status ?? '')
}

/** What a sales order is worth reading at a glance, in the overview's two tables. */
const columns = (_: Translator): Array<Column<OverviewOrder>> => [
  {
    key: 'name',
    label: _('sale_backend.field.name'),
    priority: 'primary',
    width: 'wide',
    cell: (row) => <Link label={row.name} href={row.detailHref} />,
  },
  {
    key: 'customer',
    label: _('sale_backend.field.customer'),
    priority: 'secondary',
    cell: (row) => String(row.partnerName ?? row.partnerId),
  },
  {
    key: 'date',
    label: _('sale_backend.field.dateOrder'),
    cell: (row) => String(row.dateOrder).slice(0, 10),
    kind: 'date',
  },
  {
    key: 'invoice',
    label: _('sale_backend.field.invoiceStatus'),
    cell: (row) =>
      badge(invoiceLabel(_, row.invoiceStatus), invoiceTone(row.invoiceStatus), String(row.invoiceStatus)),
    kind: 'status',
  },
  {
    key: 'locked',
    label: _('sale_backend.field.locked'),
    cell: (row) =>
      badge(
        row.locked ? _('sale_backend.order.locked') : _('sale_backend.order.unlocked'),
        row.locked ? 'warning' : 'neutral',
      ),
    kind: 'status',
  },
  {
    key: 'total',
    label: _('sale_backend.field.amountTotal'),
    cell: (row) => formatMoney(_, row.amountTotal, row.currency),
    align: 'end',
    kind: 'currency',
  },
]

/** The orders as a compact table, or the empty state the caller names when there are none. */
export const ordersTable = (_: Translator, rows: OverviewOrder[], empty: ReturnType<typeof emptyState>) =>
  rows.length
    ? dataTable(_, {
        columns: columns(_),
        responsive: 'scroll',
        gutter: 'compact',
        rows,
        id: (row) => row.id,
        rowHref: (row) => row.href,
      })
    : empty
