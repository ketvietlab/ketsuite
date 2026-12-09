import type { SaleGroup } from '../../group.ts'
import { analysisIslands } from './islands.ts'
import { ANALYSIS_PATH, ANALYSIS_READ_PATH } from './paths.ts'
import { analysisPage, analysisRead } from './routes.ts'
import { analysisWords } from './words.ts'

export const analysisGroup: SaleGroup = {
  islands: analysisIslands,
  menus: {
    // Sales by period, salesperson, team, customer or product (D19).
    'sale.analysis': {
      parent: 'sale',
      label: 'menu.analysis',
      path: ANALYSIS_PATH,
      needs: 'sale.analyzeSales',
      sequence: 1040,
    },
  },
  // What one product sold, a row per variant (P32), opened from the product page; without one, D19.
  routes: { [ANALYSIS_PATH]: analysisPage, [ANALYSIS_READ_PATH]: analysisRead },
  messages: analysisWords,
}
