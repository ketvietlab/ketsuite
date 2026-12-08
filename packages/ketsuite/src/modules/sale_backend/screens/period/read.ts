// What the overview and the analysis both read on the server: the period in the address, the
// recent periods to offer, and the margin for readers who may see costs.

import { dateBucket } from '@ketvietlab/ketjs'
import type { Route, ServeContext } from '@ketvietlab/ketjs'
import { periodKind, previousPeriod } from '../../../sale/report/analysis.ts'
import { timezoneOf } from '../../../backend/screen.ts'

type Row = Record<string, unknown>
type Req = Parameters<Route>[1]

export type Margin = {
  totals: { margin: string; unknownLines: number }
  previousTotals: { margin: string }
  groups: Row[]
}

/** The period kept in the address when it is one, else none: the functions then take the current one. */
export const periodParam = (url: URL) => {
  const period = url.searchParams.get('period') ?? ''
  return periodKind(period) ? period : ''
}

/** The `count` periods up to the one holding today, oldest first. */
export async function recentPeriods(
  ctx: ServeContext,
  url: URL,
  req: Req,
  kind: 'month' | 'year',
  count: number,
) {
  const periods = [String(dateBucket(new Date().toISOString(), kind, await timezoneOf(ctx, url, req)))]
  while (periods.length < count) periods.unshift(previousPeriod(periods[0]!)!)
  return periods
}

/** The margin of a period or grouping, or null for a reader who may not see costs. */
export async function marginOf(ctx: ServeContext, url: URL, req: Req, args: Row): Promise<Margin | null> {
  if (!(await ctx.allows('sale.analyzeSalesMargin', url, req))) return null
  return (await ctx.call('sale.analyzeSalesMargin', args, url, req)) as unknown as Margin
}

/** The messages of the reader's language whose keys start with one of `prefixes`: what an island translates with. */
export async function messagesOf(
  ctx: ServeContext,
  req: Req,
  lang: 'vi' | 'en',
  prefixes: readonly string[],
): Promise<Record<string, string>> {
  const manifest = await ctx.live(req)
  return Object.fromEntries(
    Object.entries(manifest.messages?.[lang] ?? {})
      .filter(([key]) => prefixes.some((prefix) => key.startsWith(prefix)))
      .map(([key, value]) => [key, String(value)]),
  )
}

/** The page address a read was made for, on the read's own origin: its query holds the filters. */
export function pageUrlOf(url: URL, href: unknown): URL {
  const target = new URL(typeof href === 'string' && href.startsWith('/') ? href : '/', url)
  return target.origin === url.origin ? target : new URL('/', url)
}
