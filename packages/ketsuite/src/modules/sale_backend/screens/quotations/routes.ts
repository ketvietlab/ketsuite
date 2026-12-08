import { text } from '@ketvietlab/ketjs'
import type { Route, ServeContext } from '@ketvietlab/ketjs'
import { seeOther } from '../../../backend/forms.ts'
import { rowListIslands, rowListReadRoute } from '../../../backend/row-list-islands.ts'
import { rowListBar, rowListTarget } from '../../../backend/row-list-read.ts'
import { adminPage, inLocale, localeQuery } from '../../../backend/screen.ts'
import type { AnyRow } from '../../../backend/screen.ts'
import { createQuotation } from '../order/create.ts'
import { crossSite } from '../order/guard.ts'
import { orderPageHref, quotationCreatePath, quotationListPath } from '../order/href.ts'
import { quotationListSearch } from '../search/quotation-spec.ts'
import { quotationBarOptions } from './bar.ts'
import { QUOTATIONS_PATH, QUOTATIONS_READ_PATH } from './paths.ts'
import { printReportOf } from './print.ts'
import { quotationListProps } from './props.ts'
import { readQuotations } from './read.ts'
import { quotationsScreen } from './shell.tsx'

/** The quotations list: the frame and title from the server, the rows from the islands. */
export const quotationsRoute =
  (ctx: ServeContext): Route =>
  async (url, req) => {
    if (req.method === 'POST') {
      if (crossSite(req)) return text('Forbidden', { status: 403 })
      const createPath = quotationCreatePath(url)
      const result = await createQuotation(ctx, url, req)
      return (result as AnyRow).ok
        ? seeOther(quotationListPath(url))
        : seeOther(`${createPath}${createPath.includes('?') ? '&' : '?'}invalid=1`)
    }
    if (req.method !== 'GET') return text('GET or POST', { status: 405 })
    if (!(await ctx.allows('sale.listOrders', url, req))) return text('Forbidden', { status: 403 })
    return adminPage(ctx, url, req, {
      title: 'sale_backend.quotations.title',
      body: async (_, frame) => {
        const target = rowListTarget(url, `${url.pathname}${url.search}`, QUOTATIONS_PATH)!
        const bar = await rowListBar(
          ctx,
          url,
          req,
          quotationListSearch,
          target,
          await quotationBarOptions(ctx, url, req, _),
        )
        const islands = rowListIslands(
          quotationListProps(_, {
            href: `${target.pathname}${target.search}`,
            read: inLocale(url, QUOTATIONS_READ_PATH),
            bar,
            detailSuffix: localeQuery(url),
            printReport: await printReportOf(ctx, url, req, 'sale.quotation'),
          }),
        )
        return quotationsScreen(_, frame, {
          islands,
          createHref: (await ctx.allows('sale.createOrder', url, req)) ? orderPageHref(url, null) : null,
          lang: _.locale === 'en' ? 'en' : 'vi',
        })
      },
    })
  }

/** One page of quotations for the islands, answered to whoever may open the list. */
export const quotationsReadRoute = rowListReadRoute(readQuotations)
