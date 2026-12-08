// The shapes the sales teams group passes between its server read, its list islands and its modal.

import type { IslandProps } from '@ketvietlab/ketjs-view'
import type { Row } from '@ketvietlab/ketjs'
import type { FaifoTableLabels } from 'faifo-design'
import type { PagedAnswer, PagedQuery } from '../../../../ui/client/paged-collection-store.ts'
export type TeamRow = Row & {
  id: string
  name: string
  leaderName: string
  memberCount: number
  monthlyTarget: string
  active: boolean
  editHref: string
}
export type TeamQuery = PagedQuery & { href: string }
export type TeamAnswer = PagedAnswer<TeamQuery> & {
  rows: TeamRow[]
  isEmpty: boolean
  counts: { active: number; archived: number; all: number }
  previous?: string
  next?: string
}
export type TeamProps = IslandProps & {
  key: string
  query: TeamQuery
  source: string
  labels: FaifoTableLabels & Record<string, string>
}
export type TeamModalData = {
  lang: 'vi' | 'en'
  record: {
    id: string
    name: string
    leaderId: string
    memberIds: string[]
    monthlyTarget: string
    active: boolean
    revisionId: string
  }
  display: { leaderName: string; memberNames: string; monthlyTarget: string }
  choices: { salespeople: Array<{ id: string; name: string }> }
  permissions: { edit: boolean; lifecycle: boolean }
}
