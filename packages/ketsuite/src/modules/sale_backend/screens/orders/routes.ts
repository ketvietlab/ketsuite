import { text } from '@ketvietlab/ketjs'
import type { Route, ServeContext } from '@ketvietlab/ketjs'
import { rowListIslands, rowListReadRoute } from '../../../backend/row-list-islands.ts'
import { rowListBar, rowListTarget } from '../../../backend/row-list-read.ts'
import { adminPage, inLocale, localeQuery } from '../../../backend/screen.ts'
import { saleOrderListSearch } from '../search/order-spec.ts'
import { orderBarOptions } from './bar.ts'
import { ORDERS_PATH, ORDERS_READ_PATH } from './paths.ts'
import { orderPrintReport } from './print.ts'
import { orderListProps } from './props.ts'
import { narrowedVariant, readOrders } from './read.ts'
import { ordersScreen } from './shell.tsx'

/** The sales orders list: the frame and title from the server, the rows from the islands. */
export const ordersRoute =
  (ctx: ServeContext): Route =>
  async (url, req) => {
    if (req.method !== 'GET') return text('GET', { status: 405 })
    if (!(await ctx.allows('sale.listOrders', url, req))) return text('Forbidden', { status: 403 })
    return adminPage(ctx, url, req, {
      title: 'sale_backend.orders.title',
      body: async (_, frame) => {
        const target = rowListTarget(url, `${url.pathname}${url.search}`, ORDERS_PATH)!
        const bar = await rowListBar(
          ctx,
          url,
          req,
          saleOrderListSearch,
          target,
          await orderBarOptions(ctx, url, req, _),
        )
        const islands = rowListIslands(
          orderListProps(_, {
            href: `${target.pathname}${target.search}`,
            read: inLocale(url, ORDERS_READ_PATH),
            bar,
            detailSuffix: localeQuery(url),
            printReport: await orderPrintReport(ctx, url, req),
          }),
        )
        const productId = url.searchParams.get('productId') || null
        const without = new URL(url)
        without.searchParams.delete('productId')
        return ordersScreen(_, frame, {
          islands,
          lang: _.locale === 'en' ? 'en' : 'vi',
          ...(productId
            ? {
                narrowedTo: {
                  label: await narrowedVariant(ctx, url, req, productId),
                  clearHref: `${without.pathname}${without.search}`,
                },
              }
            : {}),
        })
      },
    })
  }

/** One page of sales orders for the islands, answered to whoever may open the list. */
export const ordersReadRoute = rowListReadRoute(readOrders)
