import type { RouteEntry } from '@ketvietlab/ketjs'
import { saleOrderCommand } from '../../record/workflow.ts'
import { saleOrderContext } from './context.ts'
import { newQuotationRoute } from './new-quotation-route.ts'
import { orderDetailRoute } from './page-route.ts'

/** The order's page, its create route, its command and the page's context read. */
export const orderRoutes: Record<string, RouteEntry> = {
  '/admin/sales/order-command': saleOrderCommand,
  '/admin/sales/record/{id}/context': saleOrderContext,
  '/admin/sales/quotations/new': newQuotationRoute,
  '/admin/sales/quotations/{id}': orderDetailRoute,
  '/admin/sales/orders/{id}': orderDetailRoute,
}
