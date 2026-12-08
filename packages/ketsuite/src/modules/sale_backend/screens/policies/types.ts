// The shapes the invoicing policy group passes between its server read, its list island and its modal.

import type { IslandProps } from '@ketvietlab/ketjs-view'
import type { Row } from '@ketvietlab/ketjs'
import type { FaifoTableLabels } from 'faifo-design'
import type { POLICY_SETTINGS } from './paths.ts'
import type { PagedAnswer, PagedQuery } from '../../../../ui/client/paged-collection-store.ts'
export type PolicySetting = (typeof POLICY_SETTINGS)[number]
export type PolicyRow = Row & {
  id: string
  defaultCode: string
  name: string
  categoryName: string
  type: string
  policy: string
  setting: PolicySetting
  editHref: string
}
export type PolicyQuery = PagedQuery & { href: string }
export type PolicyAnswer = PagedAnswer<PolicyQuery> & {
  rows: PolicyRow[]
  isEmpty: boolean
  counts: Record<'all' | PolicySetting, number>
  previous?: string
  next?: string
}
export type PolicyProps = IslandProps & {
  key: string
  query: PolicyQuery
  source: string
  labels: FaifoTableLabels & Record<string, string>
}
export type PolicyModalData = {
  lang: 'vi' | 'en'
  record: {
    id: string
    name: string
    defaultCode: string
    categoryName: string
    type: string
    invoicePolicy: string
    setting: PolicySetting
    revisionId: string
  }
  /** The company default for goods (D20), named in the "follow the sales settings" choice. */
  goodsDefault: 'order' | 'delivery'
  permissions: { edit: boolean }
}
