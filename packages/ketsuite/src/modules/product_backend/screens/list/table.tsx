import { FaifoTable, Text } from 'faifo-design'
import type { JSXChild } from '@ketvietlab/ketjs-view'
import { format } from './format.ts'
import type { Wording } from './present.ts'
import { dash, statusBadge } from './row-parts.tsx'
import { nameCell } from './thumbnail.tsx'
import type {
  ListColumn as Column,
  ListTableGroup as TableGroup,
  ProductListAnswer,
  ProductListGroup,
  ProductListProps,
  ProductListRow,
} from './types.ts'
import { BULK_FORM } from './paths.ts'

/** What the table needs from the store beyond the answer. */
export type TableState = {
  props: ProductListProps
  wording: Wording
  recordHref: (row: ProductListRow) => string
  currentRow: string | undefined
  selection: { ids: string[]; anchor: string | null }
  select: (ids: string[], anchor: string | null) => void
  busy: boolean
}

export const productColumns = (
  props: ProductListProps,
  wording: Wording,
  answer: ProductListAnswer | null,
) => {
  const { labels, price, quantity, percent, typeLabel } = wording
  const status = (row: ProductListRow) => statusBadge(wording, row)
  const sort = answer?.query.sort[0]
  const sortable = (key: string, label: string): Partial<Column> => {
    const link = answer?.sort[key]
    if (!link) return {}
    const direction = sort?.key === key ? sort.dir : null
    // The header's name says what following it does.
    return {
      sortHref: link,
      sortDirection: direction,
      sortLabel: format(labels[direction === 'asc' ? 'sort.desc' : 'sort.asc'], { column: label }),
    }
  }
  const column = (
    key: string,
    label: string,
    cell: (row: ProductListRow) => JSXChild,
    extra: Partial<Column> = {},
    sortKey?: string,
  ): Column => ({ key, label, cell, ...extra, ...(sortKey ? sortable(sortKey, label) : {}) })
  return [
    column(
      'name',
      labels['col.product'],
      (row) => nameCell(props, row),
      { priority: 'primary', width: 'wide', wrap: true, kind: 'media' },
      'name',
    ),
    column(
      'type',
      labels['col.type'],
      (row) => Text({ children: typeLabel(row.type), variant: 'bodyMd' }),
      { priority: 'tertiary' },
      'type',
    ),
    column(
      'category',
      labels['col.category'],
      (row) => (row.category ? Text({ children: row.category, variant: 'bodyMd' }) : dash()),
      {
        wrap: true,
      },
    ),
    ...(answer?.stock
      ? [
          column(
            'available',
            labels['col.available'],
            (row) =>
              row.available === null
                ? dash()
                : Text({ children: quantity(row.available), variant: 'bodyMd', numeric: true }),
            { align: 'end', kind: 'number' },
            'available',
          ),
        ]
      : []),
    column(
      'listPrice',
      labels['col.price'],
      (row) => Text({ children: price(row), variant: 'bodyMd', numeric: true }),
      { align: 'end', kind: 'currency' },
      'listPrice',
    ),
    ...(answer?.money
      ? [
          column(
            'margin',
            labels['col.margin'],
            (row) =>
              row.margin === null
                ? dash()
                : Text({ children: `${percent(row.margin)}%`, variant: 'bodyMd', numeric: true }),
            { align: 'end', priority: 'tertiary', kind: 'number', width: 'narrow' },
          ),
        ]
      : []),
    column(
      'variants',
      labels['col.variants'],
      (row) =>
        row.variants ? Text({ children: String(row.variants), variant: 'bodyMd', numeric: true }) : dash(),
      { align: 'end', priority: 'tertiary', kind: 'number', width: 'narrow' },
    ),
    column('status', labels['col.status'], status, { kind: 'status' }),
  ]
}

/** A group of the table, named and counted, with its own rows and pager. */
export const tableGroups = (wording: Wording, groups: readonly ProductListGroup[]): TableGroup[] =>
  groups.map((group) => ({
    id: group.id,
    label: wording.groupName(group),
    count: group.count,
    open: group.open,
    href: group.href,
    ...(group.rows ? { rows: group.rows } : {}),
    ...(group.groups ? { children: tableGroups(wording, group.groups) } : {}),
    ...(group.pager
      ? {
          pager: {
            label: format(wording.labels.range, {
              from: group.pager.from,
              to: group.pager.to,
              total: group.pager.total,
            }),
            ...(group.pager.previous ? { prev: group.pager.previous } : {}),
            ...(group.pager.next ? { next: group.pager.next } : {}),
          },
        }
      : {}),
  }))

export const productTable = (state: TableState, answer: ProductListAnswer | null) =>
  FaifoTable<ProductListRow>({
    rows: answer?.rows ?? [],
    columns: productColumns(state.props, state.wording, answer),
    id: (row) => row.id,
    rowName: (row) => row.name,
    rowHref: state.recordHref,
    currentRow: state.currentRow,
    ...(state.props.bulk
      ? {
          selection: { formId: BULK_FORM, fieldName: 'selected' },
          selectionState: { ...state.selection, onChange: state.select },
        }
      : {}),
    busy: state.busy && Boolean(answer),
    loading: answer ? undefined : { rows: Math.min(state.props.pageSize, 10), lines: { name: 2 } },
    responsive: 'stack',
    ...(answer?.groups ? { groups: tableGroups(state.wording, answer.groups) } : {}),
    labels: state.wording.labels,
  })
