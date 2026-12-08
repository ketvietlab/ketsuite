import type { Translator } from '@ketvietlab/ketjs'
import { badge, designSystem, formatMoney } from '../../../../ui/index.ts'
import type { Column } from '../../../../ui/index.ts'
import { labelOf } from '../shared.tsx'

import type { SalesOrderRow } from './types.ts'

const invoiceTone = (status: unknown) =>
  status === 'to invoice' ? 'warning' : status === 'invoiced' ? 'positive' : 'neutral'

/**
 * What a sales order is worth reading at a glance in a server-rendered table: the overview's
 * recent orders. The orders list itself draws `columns.ts` through its islands.
 */
export const salesOrderColumns = (
  _: Translator,
  detailSuffix: string,
  printReport?: { id: string; title: string } | undefined,
): Array<Column<SalesOrderRow>> => [
  {
    key: 'name',
    label: _('sale_backend.field.name'),
    priority: 'primary',
    width: 'wide',
    cell: (row) =>
      designSystem.Link({
        label: String(row.name),
        href: `/admin/sales/orders/${encodeURIComponent(String(row.id))}${detailSuffix}`,
      }),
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
      badge(
        labelOf(_, 'invoiceStatus', row.invoiceStatus),
        invoiceTone(row.invoiceStatus),
        String(row.invoiceStatus),
      ),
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
  ...(printReport
    ? [
        {
          key: 'print',
          label: _('backend.print.label'),
          align: 'end' as const,
          cell: (row: SalesOrderRow) =>
            designSystem.Link({
              label: _('backend.print.label'),
              href: `/reports/${encodeURIComponent(printReport.id)}/${encodeURIComponent(String(row.id))}${detailSuffix}`,
            }),
        },
      ]
    : []),
]
