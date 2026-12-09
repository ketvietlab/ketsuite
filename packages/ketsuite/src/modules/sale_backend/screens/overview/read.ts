// The overview's one read: counters, the two order tables and the month's figures, for one address.

import type { Route, ServeContext } from '@ketvietlab/ketjs'
import { localeQuery, timezoneOf } from '../../../backend/screen.ts'
import type { AnyRow } from '../../../backend/screen.ts'
import { orderPageHref } from '../order/href.ts'
import { partnerNames } from '../orders/partner-names.ts'
import { ANALYSIS_PATH } from '../analysis/paths.ts'
import { ordersHref, withScope } from '../period/links.ts'
import { marginOf, messagesOf, periodParam, recentPeriods } from '../period/read.ts'
import { OVERVIEW_MESSAGE_PREFIXES, OVERVIEW_PATH } from './paths.ts'
import type {
  OverviewAnswer,
  OverviewMonth,
  OverviewOrder,
  SaleCounts,
  SalesOverviewReport,
} from './types.ts'

type Req = Parameters<Route>[1]

/** How many sales orders the overview shows before handing over to the list. */
const RECENT_ORDERS = 5

/**
 * Counted in the database rather than loaded and counted here: at import scale the overview was
 * materialising the whole order table for four numbers. "New today" is the reader's today, so the
 * counting happens in their timezone.
 */
async function counters(ctx: ServeContext, url: URL, req: Req, page: URL) {
  const [counts, recent, awaiting] = await Promise.all([
    ctx.call(
      'sale.countOrders',
      { timezone: await timezoneOf(ctx, url, req) },
      url,
      req,
    ) as Promise<SaleCounts>,
    // The last few, not a page of them: the overview links to the list for the rest.
    ctx.call('sale.listOrders', { state: 'sale', limit: RECENT_ORDERS }, url, req) as Promise<AnyRow[]>,
    ctx.call('sale.listOrders', { state: 'sent', limit: 10 }, url, req) as Promise<AnyRow[]>,
  ])
  const names = await partnerNames(ctx, url, req, [...recent, ...awaiting])
  const tail = localeQuery(page)
  const withLinks = (rows: AnyRow[]): OverviewOrder[] =>
    rows.map((row) => ({
      ...row,
      id: String(row.id),
      name: String(row.name),
      partnerName: names.get(String(row.partnerId)),
      detailHref: `/admin/sales/orders/${encodeURIComponent(String(row.id))}${tail}`,
      href: orderPageHref(page, row),
    }))
  return { counts, recent: withLinks(recent), awaiting: withLinks(awaiting) }
}

/** The month part (D18), or null for a reader who cannot read sales figures; margin is added for those who may read costs. */
async function monthPart(ctx: ServeContext, url: URL, req: Req, page: URL): Promise<OverviewMonth | null> {
  if (!(await ctx.allows('sale.getSalesOverview', url, req))) return null
  const period = periodParam(page)
  const raw = (await ctx.call('sale.getSalesOverview', period ? { period } : {}, url, req)) as unknown as
    | (Omit<SalesOverviewReport, 'teams' | 'salespeople' | 'expiring'> & {
        ok: boolean
        teams: SalesOverviewReport['teams']
        salespeople: SalesOverviewReport['salespeople']
        expiring: SalesOverviewReport['expiring']
      })
    | null
  if (!raw?.ok) return null
  const margin = await marginOf(ctx, url, req, { period: raw.period })
  const months = await recentPeriods(ctx, url, req, 'month', 6)
  if (!months.includes(raw.period)) months.push(raw.period)
  const report: SalesOverviewReport = {
    ...raw,
    teams: raw.teams.map((team) => ({
      ...team,
      href: ordersHref(page, { period: raw.period, teamId: team.id }),
    })),
    salespeople: raw.salespeople.map((person) => ({
      ...person,
      href: ordersHref(page, { period: raw.period, userId: person.id }),
    })),
    expiring: raw.expiring.map((quotation) => ({
      ...quotation,
      href: orderPageHref(page, { id: quotation.id, state: 'sent' }),
    })),
  }
  return {
    report,
    margin: margin?.totals ? { ...margin.totals, previous: margin.previousTotals.margin } : null,
    months: months.map((month) => ({
      period: month,
      href: withScope(page, OVERVIEW_PATH, { period: month }),
    })),
    revenueHref: ordersHref(page, { period: raw.period }),
    analysisHref: withScope(page, ANALYSIS_PATH, {
      period: raw.period.slice(0, 4),
      groupBy: 'month',
      ...(margin ? { measure: 'margin' } : {}),
    }),
  }
}

/** The overview for the address `page`; the reader's company and permissions come from `url` and `req`. */
export async function overviewAnswer(
  ctx: ServeContext,
  url: URL,
  req: Req,
  page: URL,
): Promise<OverviewAnswer> {
  const lang = ctx.localeOf(url, req) === 'en' ? 'en' : 'vi'
  const [orders, month, messages] = await Promise.all([
    counters(ctx, url, req, page),
    monthPart(ctx, url, req, page),
    messagesOf(ctx, req, lang, OVERVIEW_MESSAGE_PREFIXES),
  ])
  const tail = localeQuery(page)
  return {
    lang,
    ...orders,
    hrefs: { quotations: `/admin/sales/quotations${tail}`, orders: `/admin/sales/orders${tail}` },
    month,
    messages,
  }
}
