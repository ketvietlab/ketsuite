// The shapes the attribute group passes between its server read, its list island and its modal.

import type { IslandProps } from '@ketvietlab/ketjs-view'
import type { Row } from '@ketvietlab/ketjs'
import type { FaifoTableLabels } from 'faifo-design'
import type { PagedAnswer, PagedQuery } from '../../../../ui/client/paged-collection-store.ts'

export type AttributeValueView = {
  id: string
  name: string
  htmlColor: string | null
  sequence: number
}
export type AttributeRow = Row & {
  id: string
  name: string
  active: boolean
  usageCount: number
  displayType: string
  createVariant: string
  values: AttributeValueView[]
  editHref: string
}
export type AttributeQuery = PagedQuery & { href: string }
export type AttributeAnswer = PagedAnswer<AttributeQuery> & {
  rows: AttributeRow[]
  isEmpty: boolean
  counts: { all: number }
  previous?: string
  next?: string
}
export type AttributeProps = IslandProps & {
  key: string
  lang: 'vi' | 'en'
  query: AttributeQuery
  source: string
  labels: FaifoTableLabels & Record<string, string>
}

export type AttributeValueDraft = {
  id: string
  name: string
  htmlColor: string | null
  sequence: number
  defaultPriceExtra?: string
}
export type AttributeRecord = {
  id: string
  name: string
  displayType: string
  createVariant: string
  sequence: number
  active?: boolean
  values: AttributeValueDraft[]
}
/** What `product.attributeModalContext` answers; the domain owns it (product/functions/attribute-context.ts). */
export type AttributeModalData = {
  record: AttributeRecord
  permissions: { save: boolean; archive?: boolean }
  usageCount?: number
  lang: 'vi' | 'en'
}
