import type { Row } from '@ketvietlab/ketjs'
import type { IslandProps } from '@ketvietlab/ketjs-view'
import type { FaifoTableLabels } from 'faifo-design'
import type { PagedAnswer, PagedQuery } from '../../../../ui/client/paged-collection-store.ts'
import type { SEARCH_KINDS } from './paths.ts'

export type SearchKind = (typeof SEARCH_KINDS)[number]
export type SearchQuery = PagedQuery & { href: string }
export type SearchRow = Row & {
  id: string
  recordId: string
  name: string
  code: string
  kind: SearchKind
  href: string
}
export type SearchAnswer = PagedAnswer<SearchQuery> & {
  rows: SearchRow[]
  isEmpty: boolean
  previous?: string
  next?: string
}
export type SearchProps = IslandProps & {
  key: string
  query: SearchQuery
  source: string
  labels: FaifoTableLabels & Record<string, string>
}
