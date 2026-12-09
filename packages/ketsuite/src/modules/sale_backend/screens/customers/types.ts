// The shapes the customers group passes between its server read, its list islands and its page.

import type { IslandProps } from '@ketvietlab/ketjs-view'
import type { SearchFilterConfig, FaifoTableLabels, FaifoTableServerProps } from 'faifo-design'
import type { PaymentTermAccess } from '../order/payment-term-picker.ts'
import type { PagedQuery, PagedAnswer } from '../../../../ui/client/paged-collection-store.ts'
export type CustomerRow = Record<string, unknown> & { id: string; detailHref: string }
export type CustomerQuery = PagedQuery & { href: string }
export type CustomerAnswer = PagedAnswer<CustomerQuery> & {
  rows: CustomerRow[]
  search: SearchFilterConfig
  isEmpty: boolean
  groups?: FaifoTableServerProps<CustomerRow>['groups']
  sort: Record<string, { href: string; direction?: 'asc' | 'desc' }>
  previous?: string
  next?: string
}
export type CustomerProps = IslandProps & {
  key: string
  source: string
  query: CustomerQuery
  search: SearchFilterConfig
  labels: FaifoTableLabels & Record<string, string>
}

type Row = Record<string, unknown>
/** What the customer page shows and edits; the context read answers it. */
export type CustomerPageData = {
  record: Row & { revision: number }
  draftId: string
  save: boolean
  credit: boolean
  lang: 'vi' | 'en'
  /** Whether the payment term picker may search every term, and create one from a typed name. */
  paymentTerms?: PaymentTermAccess
  choices: Record<'salespeople' | 'pricelists' | 'terms', Row[]>
  summary: {
    over: boolean
    overMessage: string
    limit: string
    paymentTermName: string
    receivable: string
    uninvoiced: string
    exposure: string
  }
  orders: Row[]
  invoices: Row[]
}
