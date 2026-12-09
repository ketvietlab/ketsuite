import {
  badge,
  code,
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

export type BomListRow = {
  id: string
  code: string
  product: string
  quantity: string
  version?: string
  state?: string
  /** Locale-aware page of this version. */
  href?: string
}

export type BomsListScreenOptions = {
  /** Grouped rows the search-filter bar decided on, when the reader grouped. */
  table?: Partial<DataTable<BomListRow>>
  rows: BomListRow[]
  /** Locale-aware URL that opens the create modal over this collection. */
  createHref: string | null
}

export const bomListColumns = (_: Translator): Array<Column<BomListRow>> => [
  {
    key: 'code',
    label: _('manufacturing_backend.field.code'),
    cell: (row) => code(row.code, 'identifier'),
    kind: 'identifier',
    priority: 'primary',
  },
  {
    key: 'product',
    label: _('manufacturing_backend.field.product'),
    cell: (row) => row.product,
    priority: 'secondary',
    width: 'wide',
  },
  {
    key: 'quantity',
    label: _('manufacturing_backend.field.quantity'),
    cell: (row) => row.quantity,
    align: 'end',
  },
  {
    key: 'version',
    label: _('manufacturing_backend.field.version'),
    cell: (row) => `v${row.version ?? '1'}`,
    align: 'end',
  },
  {
    key: 'state',
    label: _('manufacturing_backend.field.state'),
    cell: (row) =>
      badge(
        _(`manufacturing_backend.bomState.${row.state ?? 'active'}`),
        row.state === 'review' ? 'warning' : row.state === 'active' || !row.state ? 'positive' : 'neutral',
        row.state ?? 'active',
      ),
    kind: 'status',
  },
]

/** List-only BOM collection. Creation is a URL-owned modal layered by the route. */
export const bomsListScreen = (
  _: Translator,
  options: BomsListScreenOptions,
  frame: Frame = {},
): TemplateResult => {
  const collection = prepareCollectionTable(
    _,
    frame,
    {
      rows: options.rows,
      id: (row) => row.id,
      rowHref: (row) => row.href ?? '',
      columns: bomListColumns(_),
      ...options.table,
    },
    { paginate: !options.table?.groups },
  )
  return shell(
    _,
    _('manufacturing_backend.boms.title'),
    <ListPage
      variant="operational"
      frame={collection.frame}
      title={_('manufacturing_backend.boms.title')}
      controls={collectionControls(_, _('manufacturing_backend.boms.title'), collection.frame)}
      headerActions={
        options.createHref ? (
          <LinkButton
            label={_('manufacturing_backend.boms.create')}
            href={options.createHref}
            variant="primary"
          />
        ) : undefined
      }
      actions={collectionActions(_, collection.frame)}
      footer={`${_('manufacturing_backend.boms.title')}: ${String(collection.total)}`}
      body={
        options.rows.length || options.table?.groups?.length
          ? collectionTable(_, collection.table)
          : emptyState(_('manufacturing_backend.empty.boms'), _('manufacturing_backend.empty.bomsHint'))
      }
    />,
    { ...collection.frame, chrome: null, topbar: false },
  )
}
