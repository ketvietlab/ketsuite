import type { IslandProps } from '@ketvietlab/ketjs-view'
import type { FaifoTableLabels, FaifoTableServerProps, SearchFilterConfig } from 'faifo-design'
import type { Ctx, ListState } from '@ketvietlab/ketjs'
import type { ProductListLabels } from './words.ts'
import type { SavedFilter } from './filters/state.ts'

/** What stock adds to the list. */
export type ProductListStock = {
  /**
   * The sellable quantity of every template that keeps stock, in the company in scope.
   * A template that does not keep stock is absent, which the list shows as a dash rather
   * than as zero. The whole catalogue at once: the out-of-stock preset and its count,
   * and the sort by quantity, need every figure anyway.
   */
  availability(ctx: Ctx): Promise<Map<string, number>>
}

export type ProductListRow = {
  id: string
  name: string
  type: string
  /** The default variant's code, else the product's code base a variant holds, else the first variant's. */
  code: string | null
  categoryId: string | null
  category: string | null
  uomId: string | null
  unit: string | null
  listPrice: string
  /** The lowest price a selling variant has before pricelists: own price, or list price plus extras. */
  fromPrice: string
  /** The selling variants do not all sell for `fromPrice`. */
  priceVaries: boolean
  saleOk: boolean
  purchaseOk: boolean
  active: boolean
  /** Selling combinations; zero for a template without attributes. */
  variants: number
  /** The primary image's attachment. */
  image: string | null
  /** Margin on the sales price, in percent; null without the money permission or a known cost. */
  margin: number | null
  /** Sellable now; null when the product keeps no stock or stock is not installed. */
  available: number | null
}

export type ProductListGroup = {
  /** The group's path, as the list state keys open groups and group pages. */
  id: string
  field: string
  value: unknown
  /** The name a reference value stands for (a category, a unit); the island words the rest. */
  name: string | null
  count: number
  open: boolean
  /** Opens or closes this group. */
  href: string
  rows?: ProductListRow[]
  groups?: ProductListGroup[]
  pager?: { from: number; to: number; total: number; previous: string | null; next: string | null }
}

export type ProductListFavorite = SavedFilter

export type ProductListAnswer = {
  /** The query as applied: unknown values dropped, the page clamped. */
  query: ListState
  /** The list's URL for that query; the island writes it back when it differs. */
  href: string
  total: number
  page: number
  pages: number
  pageSize: number
  rows: ProductListRow[]
  groups: ProductListGroup[] | null
  /** Templates each preset would show, with the rest of the query applied. */
  counts: Record<string, number>
  /** Nothing recorded yet, as opposed to nothing matching. */
  isEmpty: boolean
  /** Per sortable column, the link that sorts by it (the current one turns it around). */
  sort: Record<string, string>
  previous: string | null
  next: string | null
  tags?: Array<{ id: string; name: string; href: string; active: boolean }>
  favorites: ProductListFavorite[]
  money: boolean
  stock: boolean
}

export type ProductListInput = { href?: unknown; pageSize?: unknown; timezone?: unknown }

/** What the three list islands receive; the shell renders them and the browser reads the rest. */
export type ProductListProps = IslandProps & {
  /** The read this viewer may call: stock's when it answers the list, product's otherwise. */
  read: string
  /** The list's URL as the server rendered it. */
  href: string
  timezone: string
  lang: string
  pageSize: number
  labels: ProductListLabels &
    FaifoTableLabels & { typeGoods: string; typeService: string; typeCombo?: string; create: string }
  /** The search bar for the URL the server rendered; the island keeps it in step after that. */
  search: SearchFilterConfig
  createHref?: string | null
  /** Where selected rows are archived or deleted, and which the viewer may do; absent for neither. */
  bulk?: BulkProps | null
  /** Whether the viewer may see product images; without it a row shows no picture, not a broken one. */
  images?: boolean
}

export type BulkProps = { action: string; archive: boolean; delete: boolean; edit?: boolean }

export type ListPhase = 'loading' | 'ready' | 'failed' | 'offline' | 'denied'
export type ListColumn = FaifoTableServerProps<ProductListRow>['columns'][number]
export type ListTableGroup = NonNullable<FaifoTableServerProps<ProductListRow>['groups']>[number]
