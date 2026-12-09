// The order page's data and its shorthand types: what `/admin/sales/record/{id}/context`
// answers and what every view reads. Isomorphic, no runtime.

import type { RecordContext } from '../../../../ui/client/record-runtime.tsx'
import type { PaymentTermAccess } from './payment-term-picker.ts'
import type { OrderPayments } from '../order-payments/types.ts'

export type Row = Record<string, unknown>

export type OrderProduction = {
  id: string
  name: string
  state: string
  stateLabel: string
  productName: string
  quantity: string
  short: boolean
  reported: boolean
  /** The latest record of use on it: who on the floor reported it, when, and each line's total. */
  latest: { by: string; at: string; lines: string[] } | null
  href: string | null
}

export type OrderHistoryRow = {
  id: string
  when: string
  actor: string
  action: string
  detail: string
  detailHref: string | null
}

export type SaleOrderModalData = {
  saleWarningsOn?: boolean
  /** Set when the customer is over their credit limit counting this order (D12). */
  creditWarning?: string | null
  record: Row & { lines: Row[]; pickings: Row[]; moves?: Row[]; invoices: Row[]; deposits?: Row[] }
  permissions: Record<string, boolean>
  /** Whether the payment term picker may search every term, and create one from a typed name. */
  paymentTerms?: PaymentTermAccess
  /** Islands other modules place beside the order: its conversation and activities. */
  collaboration?: Array<{ id: string; island: string }>
  /** The production orders it opened (manufacturing M11), for a reader who may read them. */
  productions?: OrderProduction[]
  /** The documents this state prints, as links. */
  reports?: Array<{ label: string; href: string }>
  loyalty?: { label: string; href: string } | null
  choices: Record<string, Row[]>
  lang: 'vi' | 'en'
  draftId: string
  orderPayments?: OrderPayments | null
  orderPaymentsError?: boolean
  paymentDate?: string
  benefits?: {
    applied: Row[]
    available: Row[]
    cards: Row[]
    pointsEarned: unknown
    pointsSpent: unknown
    rewardSummaries?: Record<string, string>
  }
  templateSections?: Array<Row & { existing: { id: string; revision: number; active: boolean } | null }>
  matrices?: Row[]
  /** Saved lines' unit costs, for a viewer who may read them. */
  lineCosts?: Row[]
  costSummary?: { margin: string | null; label: string; currency: unknown }
  /** Who changed the order and how (D7), newest first, formatted for the reader. */
  history?: OrderHistoryRow[]
}

export type OrderContext = RecordContext<SaleOrderModalData>
