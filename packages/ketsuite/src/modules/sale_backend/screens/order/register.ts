import type { SaleGroup } from '../../group.ts'
import { orderIslands } from './islands.ts'
import { orderRoutes } from './routes.ts'
import { orderPageFill } from './fills.ts'
import { orderWords } from './words.ts'

/** Quotations and sales orders: the page, command and record context; the lists are in `screens/`. */
export const orderGroup: SaleGroup = {
  islands: orderIslands,
  joints: {
    'order.loyalty': { props: { orderId: 'id', locale: 'text?' } },
    'order.collaboration': {
      props: { resModel: 'text', resId: 'id', lang: 'text', may: 'json?' },
      multiple: true,
    },
    'order.page': {
      props: { id: 'text', title: 'text', loading: 'text', back: 'text', width: 'text?' },
    },
  },
  routes: orderRoutes,
  fills: orderPageFill,
  messages: orderWords,
}
