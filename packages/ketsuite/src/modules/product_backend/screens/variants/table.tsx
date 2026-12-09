// The Variants list's table and its empty states. Pure views of the store's answer.

import type { JSXChild } from '@ketvietlab/ketjs-view'
import { Badge, EmptyState, FaifoTable, LinkButton, Stack, Text, rowAnchorHref } from 'faifo-design'
import { formatMoney } from '../../../../ui/money-format.ts'
import { formatNumber } from '../../../../ui/number-format.ts'
import { TEMPLATE_PATH } from './paths.ts'
import { variantQueryHref } from './query.ts'
import type { VariantAnswer, VariantListLabels, VariantListQuery, VariantRow } from './types.ts'

type Context = {
  base: string
  lang: 'vi' | 'en'
  labels: VariantListLabels
  query: VariantListQuery
  currentRow: string | null
  busy: boolean
}

const fill = (text: string, values: Record<string, string>): string =>
  text.replace(/\{(\w+)\}/gu, (_, key: string) => values[key] ?? '')

/** The page of the product a SKU belongs to; its way back names the row, so the list returns to it. */
const recordHref = (c: Context, row: VariantRow): string => {
  const url = new URL(`${TEMPLATE_PATH}/${encodeURIComponent(row.templateId)}`, 'http://ket.local')
  if (c.lang === 'en') url.searchParams.set('lang', 'en')
  url.searchParams.set('returnTo', rowAnchorHref(variantQueryHref(c.base, c.query), row.id))
  return `${url.pathname}${url.search}`
}

const sortable = (c: Context, key: 'code' | 'name', label: string) => {
  const direction = c.query.sort === key ? c.query.dir : null
  const next: 'asc' | 'desc' = direction === 'asc' ? 'desc' : 'asc'
  return {
    sortHref: variantQueryHref(c.base, { ...c.query, sort: key, dir: next, page: 1 }),
    sortDirection: direction,
    // The header's name says what following it does.
    sortLabel: fill(next === 'desc' ? c.labels.sortDesc : c.labels.sortAsc, { column: label }),
  }
}

export const variantTable = (c: Context, answer: VariantAnswer | null): JSXChild => {
  const { labels, lang } = c
  const amount = (value: string | null): JSXChild =>
    value === null
      ? '—'
      : Text({ children: formatMoney({ locale: lang }, Number(value)), variant: 'bodyMd', numeric: true })
  const quantity = (value: number | null): string => (value === null ? '—' : formatNumber(lang, value, 3))
  const columns = [
    {
      key: 'name',
      label: labels.name,
      priority: 'primary' as const,
      width: 'wide' as const,
      wrap: true,
      ...sortable(c, 'name', labels.name),
      // The values tell a variant from its siblings; only a variant not selling is badged,
      // since the status facet already says which rows are shown.
      cell: (row: VariantRow) =>
        row.values || !row.active
          ? Stack({
              gap: 'none',
              items: [
                row.name,
                ...(row.values ? [Text({ children: row.values, variant: 'bodySm', tone: 'muted' })] : []),
                ...(row.active ? [] : [Badge({ label: labels.archived, tone: 'neutral', size: 'small' })]),
              ],
            })
          : row.name,
    },
    {
      key: 'code',
      label: labels.code,
      kind: 'identifier' as const,
      ...sortable(c, 'code', labels.code),
      cell: (row: VariantRow) => row.code ?? '—',
    },
    {
      key: 'barcode',
      label: labels.barcode,
      kind: 'identifier' as const,
      priority: 'tertiary' as const,
      cell: (row: VariantRow) => row.barcode ?? '—',
    },
    {
      key: 'price',
      label: labels.price,
      align: 'end' as const,
      kind: 'currency' as const,
      cell: (row: VariantRow) => amount(row.price),
    },
    ...(answer?.money
      ? [
          {
            key: 'cost',
            label: labels.cost,
            align: 'end' as const,
            kind: 'currency' as const,
            priority: 'secondary' as const,
            cell: (row: VariantRow) => amount(row.cost),
          },
        ]
      : []),
    ...(answer?.stock
      ? [
          {
            key: 'onHand',
            label: labels.onHand,
            align: 'end' as const,
            kind: 'number' as const,
            priority: 'secondary' as const,
            cell: (row: VariantRow) => quantity(row.onHand),
          },
          {
            key: 'available',
            label: labels.available,
            align: 'end' as const,
            kind: 'number' as const,
            cell: (row: VariantRow) => quantity(row.available),
          },
        ]
      : []),
  ]
  if (!answer)
    return FaifoTable<VariantRow>({ columns, rows: [], id: (row) => row.id, loading: { rows: 6 }, labels })
  return FaifoTable<VariantRow>({
    columns,
    rows: answer.rows,
    id: (row) => row.id,
    rowHref: (row) => recordHref(c, row),
    rowName: (row) => [row.name, row.values].filter(Boolean).join(' · '),
    currentRow: c.currentRow ?? undefined,
    busy: c.busy,
    labels,
    layout: 'fixed',
    responsive: 'stack',
  })
}

/** What shows in the list's place: the table, or the state that says why there is none. */
export const variantBody = (
  c: Context,
  answer: VariantAnswer | null,
  phase: 'loading' | 'ready' | 'failed' | 'offline' | 'denied',
): JSXChild[] => {
  const { labels } = c
  // A refused read says so in the list's place, not in a notice above it.
  if (phase === 'denied')
    return [EmptyState({ visual: 'locked', title: labels.deniedTitle, message: labels.deniedMessage })]
  if (!answer && phase !== 'loading') return []
  if (answer?.isEmpty)
    return [
      EmptyState({
        visual: 'start',
        title: labels.empty!,
        message: labels.emptyHint!,
        actions: LinkButton({ label: labels.goTemplates, href: TEMPLATE_PATH, variant: 'secondary' }),
      }),
    ]
  if (answer && answer.total === 0)
    return [
      EmptyState({
        visual: 'search',
        title: labels.noMatch,
        message: labels.noMatchHint,
        actions: LinkButton({
          label: labels.clearFilters,
          href: variantQueryHref(c.base, {
            ...c.query,
            q: '',
            type: 'all',
            categoryId: null,
            tagId: null,
            status: 'active',
            page: 1,
          }),
          variant: 'secondary',
        }),
      }),
    ]
  return [variantTable(c, answer)]
}
