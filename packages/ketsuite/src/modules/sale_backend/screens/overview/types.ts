// The shapes of the sales overview: what the read answers and what the island is given. No runtime.

export type SaleCounts = {
  draft: number
  sent: number
  sale: number
  toInvoice: number
  draftToday: number
  sentTotal: unknown
  saleTotal: unknown
  toInvoiceTotal: unknown
  currency: unknown
}

/** `sale.getSalesOverview` for one month (D18). */
export type SalesOverviewReport = {
  period: string
  previous: string
  currency: string
  revenue: string
  previousRevenue: string
  orders: number
  invoiced: string
  previousInvoiced: string
  teams: Array<{ id: string; name: string; target: string; invoiced: string; href: string }>
  salespeople: Array<{ id: string; name: string; revenue: string; href: string }>
  expiring: Array<{
    id: string
    name: string
    partnerName: string
    validityDate: unknown
    amount: string
    expired: boolean
    href: string
  }>
}

/** `sale.analyzeSalesMargin` totals, for readers who may see costs. */
export type SalesMargin = { margin: string; unknownLines: number; previous: string }

/** One order of the two tables: the row as the list reads it, with where its name and its row open. */
export type OverviewOrder = Record<string, unknown> & {
  id: string
  name: string
  detailHref: string
  href: string
}

/** The month part: its figures, and where each figure opens. */
export type OverviewMonth = {
  report: SalesOverviewReport
  margin: SalesMargin | null
  /** The months offered, newest last, each with its address. */
  months: Array<{ period: string; href: string }>
  revenueHref: string
  analysisHref: string
}

export type OverviewAnswer = {
  lang: 'vi' | 'en'
  counts: SaleCounts
  hrefs: { quotations: string; orders: string }
  awaiting: OverviewOrder[]
  recent: OverviewOrder[]
  /** Null for a reader who cannot read sales figures. */
  month: OverviewMonth | null
  messages: Record<string, string>
}

/** What the server gives the island: where to read, for which address, and what to say before there is an answer. */
export type OverviewProps = {
  key: string
  lang: 'vi' | 'en'
  source: string
  href: string
  labels: { loading: string; loadError: string; offline: string; denied: string; retry: string }
}
