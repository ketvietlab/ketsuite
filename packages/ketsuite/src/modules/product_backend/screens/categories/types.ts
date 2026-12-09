// The shapes the category group passes between its server read, its list island and its modal.

import type { IslandProps } from '@ketvietlab/ketjs-view'
import type { Row } from '@ketvietlab/ketjs'
import type { FaifoTableLabels } from 'faifo-design'
import type { PagedAnswer, PagedQuery } from '../../../../ui/client/paged-collection-store.ts'

export type CategoryRow = Row & {
  id: string
  name: string
  path: string
  parentId: string | null
  active: boolean
  income: string
  expense: string
  productCount: number
  editHref: string
}
export type CategoryQuery = PagedQuery & { href: string }
export type CategoryAnswer = PagedAnswer<CategoryQuery> & {
  rows: CategoryRow[]
  isEmpty: boolean
  counts: { active: number; archived: number; all: number }
  previous?: string
  next?: string
}
export type CategoryProps = IslandProps & {
  key: string
  lang: 'vi' | 'en'
  query: CategoryQuery
  source: string
  labels: FaifoTableLabels & Record<string, string>
}
export type CategoryModalData = {
  lang: 'vi' | 'en'
  record: {
    id: string
    name: string
    parentId: string
    incomeAccountId: string
    expenseAccountId: string
    active: boolean
    revision: string
    path: string
  }
  permissions: { general: boolean; accounts: boolean; lifecycle: boolean }
  parents: Array<{ value: string; label: string }>
  incomeAccounts: Array<{ value: string; label: string }>
  expenseAccounts: Array<{ value: string; label: string }>
  inherited: { income: string; expense: string }
  usage: { products: number; children: string[]; pricelists: string[] }
  canArchive: boolean
  canRestore: boolean
}
