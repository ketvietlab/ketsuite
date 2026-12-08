// The shapes the combo group passes between its server read, its list island and its modal.

import type { IslandProps } from '@ketvietlab/ketjs-view'
import type { Row } from '@ketvietlab/ketjs'
import type { FaifoTableLabels } from 'faifo-design'
import type { PagedAnswer, PagedQuery } from '../../../../ui/client/paged-collection-store.ts'
export type ComboRow = Row & {
  id: string
  name: string
  active: boolean
  itemCount: number
  productCount: number
  editHref: string
}
export type ComboQuery = PagedQuery & { href: string }
export type ComboAnswer = PagedAnswer<ComboQuery> & {
  rows: ComboRow[]
  isEmpty: boolean
  counts: { active: number; archived: number; all: number }
  previous?: string
  next?: string
}
export type ComboProps = IslandProps & {
  key: string
  lang: 'vi' | 'en'
  query: ComboQuery
  source: string
  labels: FaifoTableLabels & Record<string, string>
}
export type ComboModalData = {
  lang: 'vi' | 'en'
  record: {
    id: string
    name: string
    active: boolean
    revisionId: string
    items: Array<{ id: string; productId: string; extraPrice: string }>
  }
  choices: Array<{ value: string; label: string }>
  permissions: { edit: boolean; lifecycle: boolean }
  usage: { products: number; names: string[] }
}
