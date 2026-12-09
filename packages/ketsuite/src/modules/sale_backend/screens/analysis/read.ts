// The company analysis (D19): sales of a period grouped as the reader chooses, for one address.

import type { Route, ServeContext } from '@ketvietlab/ketjs'
import { ANALYSIS_GROUPS } from '../../../sale/report/analysis.ts'
import type { AnalysisGroup } from '../../../sale/report/analysis.ts'
import { ordersHref, scopeOf } from '../period/links.ts'
import type { OrderNarrowing } from '../period/links.ts'
import { marginOf, messagesOf, periodParam, recentPeriods } from '../period/read.ts'
import { ANALYSIS_MEASURES, ANALYSIS_MESSAGE_PREFIXES, ANALYSIS_PATH } from './paths.ts'
import type { AnalysisMeasure } from './paths.ts'
import type { AnalysisAnswer, SalesAnalysis } from './types.ts'

type Req = Parameters<Route>[1]

/** The orders a group of the analysis counts; lines without a product open the period's orders. */
const narrowingOf = (group: AnalysisGroup, period: string, key: string): OrderNarrowing =>
  group === 'month'
    ? { period: key }
    : group === 'user'
      ? { period, userId: key }
      : group === 'team'
        ? { period, teamId: key }
        : !key
          ? { period }
          : group === 'partner'
            ? { period, partnerId: key }
            : { period, templateId: key }

export async function analysisAnswer(
  ctx: ServeContext,
  url: URL,
  req: Req,
  page: URL,
): Promise<AnalysisAnswer> {
  const period = periodParam(page)
  const groupParam = page.searchParams.get('groupBy') ?? ''
  const groupBy: AnalysisGroup = ANALYSIS_GROUPS.includes(groupParam as AnalysisGroup)
    ? (groupParam as AnalysisGroup)
    : 'month'
  const measureParam = page.searchParams.get('measure') ?? ''
  const measure: AnalysisMeasure = ANALYSIS_MEASURES.includes(measureParam as AnalysisMeasure)
    ? (measureParam as AnalysisMeasure)
    : 'revenue'
  const args = { ...(period ? { period } : {}), groupBy }
  const sales = (await ctx.call('sale.analyzeSales', args, url, req)) as unknown as Omit<
    SalesAnalysis,
    'margin' | 'groups'
  > & { groups: Array<Omit<SalesAnalysis['groups'][number], 'href' | 'margin'>> }
  const margin = await marginOf(ctx, url, req, args)
  const profit = new Map((margin?.groups ?? []).map((row) => [String(row.key), String(row.margin)]))
  const analysis: SalesAnalysis = {
    ...sales,
    groups: sales.groups.map((group) => ({
      ...group,
      margin: margin ? (profit.get(group.key) ?? null) : undefined,
      href: ordersHref(page, narrowingOf(groupBy, sales.period, group.key)),
    })),
    margin: margin ? { ...margin.totals, previous: margin.previousTotals.margin } : null,
  }
  const years = (await recentPeriods(ctx, url, req, 'year', 3)).reverse()
  if (!years.includes(analysis.period.slice(0, 4))) years.push(analysis.period.slice(0, 4))
  // Each year, then its quarters from the latest; a period opened by address (a month) stays chosen.
  const periods = years.flatMap((year) => [year, ...[4, 3, 2, 1].map((quarter) => `${year}-Q${quarter}`)])
  if (!periods.includes(analysis.period)) periods.unshift(analysis.period)
  const lang = ctx.localeOf(url, req) === 'en' ? 'en' : 'vi'
  return {
    lang,
    analysis,
    measure,
    periods,
    groupKinds: [...ANALYSIS_GROUPS],
    choices: { action: ANALYSIS_PATH, hidden: scopeOf(page) },
    messages: await messagesOf(ctx, req, lang, ANALYSIS_MESSAGE_PREFIXES),
  }
}
