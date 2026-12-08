import type { SaleGroup } from '../../group.ts'
import { quotationListWords } from './words.ts'
import { QUOTATIONS_PATH, QUOTATIONS_READ_PATH } from './paths.ts'
import { quotationsReadRoute, quotationsRoute } from './routes.ts'

/** The quotations list: its menu entry, its page and the read its islands call. */
export const quotationsGroup: SaleGroup = {
  menus: {
    'sale.quotations': {
      parent: 'sale',
      label: 'menu.quotations',
      path: QUOTATIONS_PATH,
      needs: 'sale.listOrders',
      sequence: 1010,
    },
  },
  routes: {
    [QUOTATIONS_PATH]: quotationsRoute,
    [QUOTATIONS_READ_PATH]: quotationsReadRoute,
  },
  messages: quotationListWords,
}
