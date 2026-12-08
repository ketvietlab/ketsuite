import type { SaleGroup } from '../../group.ts'
import { customerIslands, customerPageIsland } from './islands.ts'
import { CUSTOMER_LIST_FN, CUSTOMER_PAGE_ISLAND, LIST_PATH } from './paths.ts'
import { customerRoutes } from './routes.ts'
import { customerMessages } from './words.ts'

export const customersGroup: SaleGroup = {
  islands: { ...customerIslands, [CUSTOMER_PAGE_ISLAND]: customerPageIsland },
  menus: {
    // Customers as Sales keeps them: contact, salesperson, pricelist and credit (D11, D12).
    'sale.customers': {
      parent: 'sale',
      label: 'menu.customers',
      path: LIST_PATH,
      needs: CUSTOMER_LIST_FN,
      sequence: 1030,
    },
  },
  routes: customerRoutes,
  messages: customerMessages,
}
