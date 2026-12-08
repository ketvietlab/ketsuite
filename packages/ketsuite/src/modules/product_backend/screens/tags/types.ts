// The shapes the tag group passes between its server read, its list island and its modal.

import type { IslandProps } from '@ketvietlab/ketjs-view'
import type { Row } from '@ketvietlab/ketjs'
import type { FaifoTableLabels } from 'faifo-design'
import type { PagedAnswer, PagedQuery } from '../../../../ui/client/paged-collection-store.ts'

export type TagRow = Row & {
  id: string
  name: string
  active: boolean
  productCount: number
  editHref: string
}
export type TagQuery = PagedQuery & { href: string }
export type TagAnswer = PagedAnswer<TagQuery> & {
  rows: TagRow[]
  isEmpty: boolean
  counts: { active: number; archived: number; all: number }
  previous?: string
  next?: string
}
export type TagProps = IslandProps & {
  key: string
  lang: 'vi' | 'en'
  query: TagQuery
  source: string
  labels: FaifoTableLabels & Record<string, string>
}
export type TagModalData = {
  lang: 'vi' | 'en'
  record: { id: string; name: string; active: boolean; revisionId: string }
  permissions: { edit: boolean; lifecycle: boolean }
  usage: { products: number; names: string[] }
}
