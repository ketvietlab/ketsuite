import type { SaleGroup } from '../group.ts'
import {
  salesConfigurationContext,
  salesConfigurationIsland,
  salesConfigurationRoute,
} from '../record/configuration-routes.tsx'
import { configurationWords } from './words.ts'

export const configurationGroup: SaleGroup = {
  islands: { 'sale.configuration-page': salesConfigurationIsland },
  menus: {
    // Configuration is behind the gear (D6): the module's own block on the settings page, beside
    // Product and Stock, rather than among the organisation's system settings.
    'admin.sale': { parent: 'admin', label: 'menu.app', icon: 'shopping-bag', sequence: 22 },
    'sale.configuration': {
      parent: 'admin.sale',
      label: 'configuration.title',
      path: '/admin/sales/configuration',
      needs: 'sale.getConfiguration',
      for: ['sale.saveConfiguration'],
      sequence: 2000,
    },
  },
  routes: {
    '/admin/sales/configuration': salesConfigurationRoute,
    '/admin/sales/configuration/context': salesConfigurationContext,
  },
  messages: configurationWords,
}
