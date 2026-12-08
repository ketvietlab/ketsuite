import { defineIsland } from '@ketvietlab/ketjs-view'
import {
  createLightboxView,
  faifoGrid,
  type FaifoGridIslandConfig,
  createRelationSelectView,
  type FaifoTableConfig,
  type LightboxConfig,
  type RelationSelectConfig,
  type SearchFilterConfig,
} from 'faifo-design'
import { createChartView, type ChartSpec } from '../../ui/client/chart-view.tsx'
import { faifoTable } from '../../ui/client/ket-table-view.tsx'
import { searchFilter } from '../../ui/client/search-filter-view.tsx'
import {
  ROW_LIST_KEY,
  ROW_LIST_PROPS,
  rowList,
  rowListControls,
  rowListFooter,
} from '../../ui/client/row-list-island.tsx'
import type { RowListProps } from '../../ui/client/row-list-island.tsx'

type ChartProps = { id: string; config: ChartSpec }
type RelationSelectProps = { id: string; config: RelationSelectConfig }
type KetTableProps = { id: string; config: FaifoTableConfig }
type SearchFilterProps = { id: string; config: SearchFilterConfig }
type LightboxProps = { id: string; config: LightboxConfig }

export const islands = {
  'backend.ket-grid': defineIsland<{ id: string; config: FaifoGridIslandConfig }>()({
    props: { id: 'id', config: 'json' },
    key: ['id'],
    client: 'client/ket-grid.mjs',
    export: 'faifoGrid',
    view: (props) => faifoGrid(props),
  }),
  /**
   * One chart. Keyed by id because a screen draws several, and an unkeyed
   * island is a single global instance — three charts would have been three
   * hydrations of the last one.
   */
  'backend.chart': defineIsland<ChartProps>()({
    props: { id: 'id', config: 'json' },
    key: ['id'],
    client: 'client/chart.mjs',
    export: 'chart',
    view: (props) => createChartView(props).view,
  }),
  'backend.relation-select': defineIsland<RelationSelectProps>()({
    props: { id: 'id', config: 'json' },
    key: ['id'],
    client: 'client/relation-select.mjs',
    export: 'relationSelect',
    view: (props) => createRelationSelectView(props),
  }),
  /** The design-system image viewer: a thumbnail that opens zoom, pan and pinch over a set of images. */
  'backend.lightbox': defineIsland<LightboxProps>()({
    props: { id: 'id', config: 'json' },
    key: ['id'],
    client: 'client/lightbox.mjs',
    export: 'lightbox',
    view: (props) => createLightboxView(props),
  }),
  'backend.ket-table': defineIsland<KetTableProps>()({
    props: { id: 'id', config: 'json' },
    key: ['id'],
    client: 'client/ket-table.mjs',
    export: 'faifoTable',
    view: (props) => faifoTable(props),
  }),
  'backend.search-filter': defineIsland<SearchFilterProps>()({
    props: { id: 'id', config: 'json' },
    key: ['id'],
    client: 'client/search-filter.mjs',
    export: 'searchFilter',
    view: (props) => searchFilter(props),
  }),
  /**
   * A collection as three islands over one paged read (`rowListIslands`): its query
   * controls, its rows and its pager, sharing one store in the browser.
   */
  'backend.row-list-controls': defineIsland<RowListProps>()({
    props: ROW_LIST_PROPS,
    key: ROW_LIST_KEY,
    client: 'client/row-list.mjs',
    export: 'rowListControls',
    view: rowListControls,
  }),
  'backend.row-list': defineIsland<RowListProps>()({
    props: ROW_LIST_PROPS,
    key: ROW_LIST_KEY,
    client: 'client/row-list.mjs',
    export: 'rowList',
    view: rowList,
  }),
  'backend.row-list-footer': defineIsland<RowListProps>()({
    props: ROW_LIST_PROPS,
    key: ROW_LIST_KEY,
    client: 'client/row-list.mjs',
    export: 'rowListFooter',
    view: rowListFooter,
  }),
}
