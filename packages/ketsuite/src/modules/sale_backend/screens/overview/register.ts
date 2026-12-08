import type { SaleGroup } from '../../group.ts'
import { overviewIslands } from './islands.ts'
import { OVERVIEW_PATH, OVERVIEW_READ_PATH } from './paths.ts'
import { overviewPage, overviewRead } from './routes.ts'
import { overviewWords } from './words.ts'

export const overviewGroup: SaleGroup = {
  islands: overviewIslands,
  menus: {
    sale: { label: 'menu.app', icon: 'shopping-bag', sequence: 22 },
    'sale.dashboard': {
      parent: 'sale',
      label: 'menu.dashboard',
      path: OVERVIEW_PATH,
      sequence: 1,
      needs: 'sale.listOrders',
    },
  },
  routes: { [OVERVIEW_PATH]: overviewPage, [OVERVIEW_READ_PATH]: overviewRead },
  messages: overviewWords,
}
