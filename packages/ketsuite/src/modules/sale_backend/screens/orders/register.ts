import type { SaleGroup } from '../../group.ts'
import { ORDERS_PATH, ORDERS_READ_PATH } from './paths.ts'
import { ordersReadRoute, ordersRoute } from './routes.ts'
import { orderListWords } from './words.ts'

/** The sales orders list: its two menu entries, its page and the read its islands call. */
export const ordersListGroup: SaleGroup = {
  menus: {
    'sale.orders': {
      parent: 'sale',
      label: 'menu.orders',
      path: ORDERS_PATH,
      needs: 'sale.listOrders',
      sequence: 1020,
    },
    // The orders waiting for an invoice: daily work, so on the sidebar (D6).
    'sale.toInvoice': {
      parent: 'sale',
      label: 'menu.toInvoice',
      path: `${ORDERS_PATH}?preset=to%20invoice`,
      needs: 'sale.listOrders',
      sequence: 1025,
    },
  },
  routes: {
    [ORDERS_PATH]: ordersRoute,
    [ORDERS_READ_PATH]: ordersReadRoute,
  },
  messages: orderListWords,
}
