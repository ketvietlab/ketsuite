import type { Translator } from '@ketvietlab/ketjs'
import { Text } from 'faifo-design'
import {
  code,
  dataTable,
  emptyState,
  formatMoney,
  formatNumber,
  icon,
  stack,
} from '../../../../ui/client/kit.ts'
import type { ProductAnalysisAnswer, ProductAnalysisRow } from './types.ts'

/** One product's sales once the answer is in: what it is, then a row per variant that opens its orders. */
export function productAnalysisBody(_: Translator, answer: ProductAnalysisAnswer) {
  const { product, rows, money } = answer
  if (!product)
    return emptyState(_('sale_backend.analysis.missing'), _('sale_backend.analysis.missingHint'), {
      icon: icon('package'),
    })
  const context = (
    <Text tone="muted">
      {_('sale_backend.analysis.context', {
        product: product.name,
        days: formatNumber(answer.lang, answer.days),
      })}
    </Text>
  )
  if (!rows.length)
    return stack([
      context,
      emptyState(_('sale_backend.analysis.empty'), _('sale_backend.analysis.emptyHint'), {
        icon: icon('shopping-bag'),
      }),
    ])
  return stack([
    context,
    dataTable(_, {
      responsive: 'stack',
      rows,
      id: (row) => row.id,
      rowHref: (row) => row.href,
      columns: [
        {
          key: 'variant',
          label: _('sale_backend.analysis.col.variant'),
          cell: (row: ProductAnalysisRow) => row.variant,
          priority: 'primary',
        },
        {
          key: 'code',
          label: _('sale_backend.analysis.col.code'),
          cell: (row) => (row.code ? code(row.code, 'identifier') : '—'),
          priority: 'secondary',
        },
        {
          key: 'quantity',
          label: _('sale_backend.analysis.col.quantity'),
          cell: (row) => formatNumber(answer.lang, row.quantity, 3),
          kind: 'number',
          align: 'end',
        },
        ...(money
          ? [
              {
                key: 'revenue',
                label: _('sale_backend.analysis.col.revenue'),
                cell: (row: ProductAnalysisRow) => formatMoney(_, row.revenue, 'VND'),
                kind: 'number' as const,
                align: 'end' as const,
              },
            ]
          : []),
        {
          key: 'orders',
          label: _('sale_backend.analysis.col.orders'),
          cell: (row) => formatNumber(answer.lang, row.orders),
          kind: 'number',
          align: 'end',
        },
        {
          key: 'lastAt',
          label: _('sale_backend.analysis.col.lastAt'),
          cell: (row) => (row.lastAt ? row.lastAt.slice(0, 10) : '—'),
          priority: 'secondary',
        },
      ],
    }),
  ])
}
