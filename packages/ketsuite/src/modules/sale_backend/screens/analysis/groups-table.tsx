import type { Translator } from '@ketvietlab/ketjs'
import { dataTable, formatMoney, formatNumber } from '../../../../ui/client/kit.ts'
import { percentText } from '../period/format.ts'
import { groupLabel } from './chart.tsx'
import type { AnalysisGroupRow, SalesAnalysis } from './types.ts'

const n = (value: unknown): number => Number(value ?? 0)

/** One row per group; each opens the orders it counts. */
export function groupsTable(
  _: Translator,
  lang: 'vi' | 'en',
  a: SalesAnalysis,
  monthName: (key: string) => string,
) {
  const money = (value: unknown) => formatMoney(_, value, a.currency)
  const total = a.totals.revenue
  return dataTable(_, {
    responsive: 'stack',
    rows: a.groups,
    id: (group) => group.key || '-',
    rowHref: (group) => group.href,
    columns: [
      {
        key: 'label',
        label: _(`sale_backend.report.group.${a.groupBy}`),
        priority: 'primary',
        cell: (group: AnalysisGroupRow) => groupLabel(_, a, group, monthName),
      },
      {
        key: 'revenue',
        label: _('sale_backend.report.revenue'),
        align: 'end',
        kind: 'currency',
        cell: (group) => money(group.revenue),
      },
      {
        key: 'orders',
        label: _('sale_backend.report.orders'),
        align: 'end',
        kind: 'number',
        cell: (group) => formatNumber(lang, group.orders),
      },
      ...(a.margin
        ? [
            {
              key: 'margin',
              label: _('sale_backend.report.margin'),
              align: 'end' as const,
              kind: 'currency' as const,
              cell: (group: AnalysisGroupRow) => (group.margin == null ? '—' : money(group.margin)),
            },
          ]
        : []),
      {
        key: 'share',
        label: _('sale_backend.report.share'),
        align: 'end',
        kind: 'number',
        cell: (group) => (n(total) ? percentText(_, n(group.revenue) / n(total)) : '—'),
      },
    ],
  })
}
