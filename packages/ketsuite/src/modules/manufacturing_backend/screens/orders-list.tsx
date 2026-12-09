import {
  badge,
  collectionActions,
  collectionControls,
  collectionTable,
  emptyState,
  LinkButton,
  ListPage,
  prepareCollectionTable,
  shell,
} from '../../../ui/index.ts'
import type { Translator } from '@ketvietlab/ketjs'
import type { TemplateResult } from '@ketvietlab/ketjs-view'
import type { Column, DataTable, Frame } from '../../../ui/index.ts'

export type ManufacturingOrderListRow = {
  id: string
  name: string
  product: string
  quantity: string
  state: string
  /** `ready`, `waiting` or `short` for an open order; empty once done or cancelled. */
  material?: string
  /** Position in the floor's queue, which the list is sorted by unless the reader sorts. */
  queue?: number
  /** Locale-aware order-detail URL supplied by the route. */
  href: string
}

export type OrdersListScreenOptions = {
  /** Grouped rows the search-filter bar decided on, when the reader grouped. */
  table?: Partial<DataTable<ManufacturingOrderListRow>>
  rows: ManufacturingOrderListRow[]
  /** Locale-aware `/admin/manufacturing/new` URL supplied by the route. */
  /** Only for a reader who may plan an order: sales reads the list without it (Q20). */
  createHref: string | null
}

const stateTone = (state: string): 'positive' | 'danger' | 'warning' | 'neutral' =>
  state === 'done'
    ? 'positive'
    : state === 'cancelled'
      ? 'danger'
      : state === 'in_progress'
        ? 'warning'
        : 'neutral'

export const manufacturingOrderListColumns = (_: Translator): Array<Column<ManufacturingOrderListRow>> => [
  {
    key: 'name',
    label: _('manufacturing_backend.field.name'),
    cell: (row) => row.name,
    priority: 'primary',
    width: 'wide',
  },
  {
    key: 'product',
    label: _('manufacturing_backend.field.product'),
    cell: (row) => row.product,
    priority: 'secondary',
  },
  {
    key: 'quantity',
    label: _('manufacturing_backend.field.quantity'),
    cell: (row) => row.quantity,
    align: 'end',
  },
  {
    key: 'state',
    label: _('manufacturing_backend.field.state'),
    cell: (row) => badge(_(`manufacturing_backend.state.${row.state}`), stateTone(row.state), row.state),
    kind: 'status',
  },
  {
    key: 'material',
    label: _('manufacturing_backend.field.material'),
    cell: (row) =>
      row.material
        ? badge(
            _(`manufacturing_backend.material.${row.material}`),
            row.material === 'ready' ? 'positive' : row.material === 'waiting' ? 'warning' : 'danger',
            row.material,
          )
        : '—',
    kind: 'status',
  },
]

/** List-only production-order surface. Creation belongs to `/admin/manufacturing/new`. */
export const ordersListScreen = (
  _: Translator,
  options: OrdersListScreenOptions,
  frame: Frame = {},
): TemplateResult => {
  const collection = prepareCollectionTable(
    _,
    frame,
    {
      rows: options.rows,
      id: (row) => row.id,
      rowHref: (row) => row.href,
      columns: manufacturingOrderListColumns(_),
      ...options.table,
    },
    { paginate: !options.table?.groups },
  )
  return shell(
    _,
    _('manufacturing_backend.orders.title'),
    <ListPage
      variant="operational"
      frame={collection.frame}
      title={_('manufacturing_backend.orders.title')}
      controls={collectionControls(_, _('manufacturing_backend.orders.title'), collection.frame)}
      headerActions={
        options.createHref ? (
          <LinkButton
            label={_('manufacturing_backend.orders.create')}
            href={options.createHref}
            variant="primary"
          />
        ) : undefined
      }
      actions={collectionActions(_, collection.frame)}
      footer={`${_('manufacturing_backend.orders.title')}: ${String(collection.total)}`}
      body={
        options.rows.length || options.table?.groups?.length
          ? collectionTable(_, collection.table)
          : emptyState(_('manufacturing_backend.empty.orders'), _('manufacturing_backend.empty.ordersHint'))
      }
    />,
    { ...collection.frame, chrome: null, topbar: false },
  )
}
