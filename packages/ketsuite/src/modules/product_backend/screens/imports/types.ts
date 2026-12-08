// The shapes the import group passes between its server read, its list island and its modal.

import type { IslandProps } from '@ketvietlab/ketjs-view'
import type { Row } from '@ketvietlab/ketjs'
import type { FaifoTableLabels } from 'faifo-design'
import type { PagedAnswer, PagedQuery } from '../../../../ui/client/paged-collection-store.ts'

export type ImportQuery = PagedQuery & { href: string }
export type ImportRow = Row & {
  id: string
  name: string
  actorName: string
  timezone: string
  occurredAt: string
  editHref: string
}
export type ImportAnswer = PagedAnswer<ImportQuery> & { rows: ImportRow[]; previous?: string; next?: string }
export type ImportProps = IslandProps & {
  key: string
  lang: 'vi' | 'en'
  query: ImportQuery
  source: string
  labels: FaifoTableLabels & Record<string, string>
}
export type ImportModalData = {
  lang: 'vi' | 'en'
  timezone: string
  record: Row & { id: string; name: string; data: string }
  items: Array<Row & { href: string }>
  permissions: { create: boolean }
  download: string
}
