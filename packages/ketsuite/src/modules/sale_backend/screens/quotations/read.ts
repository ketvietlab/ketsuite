import type { Route, ServeContext } from '@ketvietlab/ketjs'
import { rowListAnswer, rowListTarget } from '../../../backend/row-list-read.ts'
import type { RowListAnswer } from '../../../backend/row-list-read.ts'
import { applyRowListState } from '../../../backend/row-list.ts'
import type { AnyRow } from '../../../backend/screen.ts'
import { parseListState } from '@ketvietlab/ketjs'
import { loadSaleOrderCollection } from '../orders/collection.ts'
import { partnerNames } from '../orders/partner-names.ts'
import { quotationListSearch } from '../search/quotation-spec.ts'
import { saleGroupLabel } from '../search/labels.ts'
import { quotationBarOptions } from './bar.ts'
import { quotationRow } from './columns.ts'
import { localeSuffix, printReportOf } from './print.ts'
import { QUOTATIONS_PATH, QUOTATION_STATES } from './paths.ts'
import { quotationSummary } from './summary.ts'

/** One page of quotations for the list URL the island asks about; null when the viewer may not list. */
export const readQuotations = async (
  ctx: ServeContext,
  url: URL,
  req: Parameters<Route>[1],
  href: unknown,
): Promise<RowListAnswer | null | undefined> => {
  if (!(await ctx.allows('sale.listOrders', url, req))) return null
  const target = rowListTarget(url, href, QUOTATIONS_PATH)
  if (!target) return undefined
  const _ = ctx.translate(ctx.localeOf(url, req))
  const state = target.searchParams.get('state')
  const orders = await loadSaleOrderCollection(
    (page) =>
      ctx.call(
        'sale.listOrders',
        { ...(state ? { state } : { states: [...QUOTATION_STATES] }), ...page },
        url,
        req,
      ) as Promise<AnyRow[]>,
  )
  const names = await partnerNames(ctx, url, req, orders)
  const rows = orders
    .filter((row) => (QUOTATION_STATES as readonly string[]).includes(String(row.state)))
    .map((row) => ({ ...row, partnerName: names.get(String(row.partnerId)) }))
  const printReport = await printReportOf(ctx, url, req, 'sale.quotation')
  const answer = await rowListAnswer(ctx, url, req, {
    spec: quotationListSearch,
    rows,
    target,
    search: await quotationBarOptions(ctx, url, req, _),
    groupLabel: (key, value) => saleGroupLabel(_, key, value),
    view: (row) => quotationRow(_, row, localeSuffix(target), printReport),
  })
  const shown = applyRowListState(
    quotationListSearch,
    parseListState(quotationListSearch, target).state,
    rows,
  )
  return { ...answer, summary: quotationSummary(_, shown) }
}
