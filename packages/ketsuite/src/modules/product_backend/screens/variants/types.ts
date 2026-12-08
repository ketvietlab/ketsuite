// What the Variants list's read answers and its islands show: no server code, so the
// islands' bundle carries only these names and types.

import type { IslandProps } from '@ketvietlab/ketjs-view'
import type { FaifoTableLabels } from 'faifo-design'
import type { SavedFilter } from '../list/filters/state.ts'

export type VariantStatus = 'active' | 'archived' | 'all'
export type VariantType = 'all' | 'goods' | 'service' | 'combo'
export type VariantSort = 'code' | 'name'

export type VariantRow = {
  id: string
  templateId: string
  code: string | null
  name: string
  /** The attribute values that tell this SKU apart (`30ml · Đỏ`); empty for a product of one SKU. */
  values: string
  barcode: string | null
  type: string
  /** What it sells for before any pricelist: its own price, or the template's plus extras. */
  price: string
  /** The company's current cost; null without the money permission or a known cost. */
  cost: string | null
  /** Null when the product keeps no stock or stock is not installed. */
  onHand: number | null
  available: number | null
  active: boolean
}

export type VariantListQuery = {
  q: string
  use?: 'all' | 'sale' | 'purchase' | 'notSold' | 'tracked'
  type: VariantType
  tagId?: string | null
  categoryId: string | null
  status: VariantStatus
  sort: VariantSort
  dir: 'asc' | 'desc'
  page: number
  pageSize: number
}

export type VariantAnswer = {
  favorites?: SavedFilter[]
  query: VariantListQuery
  total: number
  page: number
  pages: number
  rows: VariantRow[]
  counts: { active: number; archived: number; goods: number; service: number; combo?: number }
  /** The categories the menu offers: those of the company's catalogue, by name. */
  tags?: Array<{ id: string; name: string }>
  categories: Array<{ id: string; name: string }>
  isEmpty: boolean
  /** Whether the viewer sees costs; the column is absent otherwise. */
  money: boolean
  /** Whether stock answered; the stock columns are absent otherwise. */
  stock: boolean
}

export type VariantListLabels = FaifoTableLabels & {
  use?: string
  useAll?: string
  useSale?: string
  usePurchase?: string
  useNotSold?: string
  useTracked?: string
  exportCsv?: string
  search: string
  searchPlaceholder: string
  searchSubmit: string
  status: string
  active: string
  archived: string
  all: string
  type: string
  typeAll: string
  goods: string
  service: string
  combo?: string
  tag: string
  tagAll: string
  category: string
  categoryAll: string
  code: string
  name: string
  barcode: string
  price: string
  cost: string
  onHand: string
  available: string
  sortAsc: string
  sortDesc: string
  noMatch: string
  noMatchHint: string
  goTemplates: string
  pager: string
  clearFilters: string
  retryHint: string
  offline: string
  deniedTitle: string
  deniedMessage: string
  missingRow: string
  /** "{from}–{to} of {total} variants", for the live region. */
  announce: string
  announceNone: string
}

export type VariantListProps = IslandProps & {
  /** The island group's identity: a new URL from the shell is a new list. */
  key: string
  /** The list's URL as the server rendered it; the base of every address the list builds. */
  href: string
  lang: 'vi' | 'en'
  query: VariantListQuery
  /** The read behind the list: stock's where the viewer may read it, the catalogue's otherwise. */
  read: string
  labels: VariantListLabels
}
