// The shapes of the sales analysis screens: what each read answers and what each island is given. No runtime.

import type { AnalysisMeasure } from './paths.ts'

/** What sales can be grouped by (D19); the server names the kinds so the island needs no domain code. */
export type AnalysisGroupKind = 'month' | 'user' | 'team' | 'partner' | 'product'

export type AnalysisGroupRow = {
  key: string
  label: string
  revenue: string
  orders: number
  margin?: string | null
  /** The orders this group counts. */
  href: string
}

/** `sale.analyzeSales`, with each group's profit when the reader may see costs. */
export type SalesAnalysis = {
  period: string
  previous: string
  groupBy: AnalysisGroupKind
  currency: string
  totals: { revenue: string; orders: number }
  previousTotals: { revenue: string; orders: number }
  groups: AnalysisGroupRow[]
  margin: { margin: string; unknownLines: number; previous: string } | null
}

export type AnalysisAnswer = {
  lang: 'vi' | 'en'
  analysis: SalesAnalysis
  measure: AnalysisMeasure
  /** The periods offered: each year offered with its quarters, newest first. */
  periods: string[]
  groupKinds: AnalysisGroupKind[]
  /** Where the choices apply, with the query values they carry along (the company scope). */
  choices: { action: string; hidden: Record<string, string> }
  messages: Record<string, string>
}

/** One variant's sales in the window; revenue is null for a reader without money. */
export type ProductAnalysisRow = {
  id: string
  variant: string
  code: string
  quantity: number
  revenue: number | null
  orders: number
  lastAt: string | null
  /** The orders that sold it. */
  href: string
}

export type ProductAnalysisAnswer = {
  lang: 'vi' | 'en'
  /** Null when the page was opened without a product it can read. */
  product: { name: string } | null
  days: number
  rows: ProductAnalysisRow[]
  /** Whether the reader may see revenue (the product's money rule, P16). */
  money: boolean
  messages: Record<string, string>
}

export type { ScreenProps as AnalysisProps } from '../../../../ui/client/screen-island.tsx'
