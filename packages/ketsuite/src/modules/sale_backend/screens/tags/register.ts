import type { SaleGroup } from '../../group.ts'
import { saleTagIslands } from './islands.ts'
import { tagRoutes } from './routes.ts'
import { tagMessages } from './words.ts'

export const tagsGroup: SaleGroup = {
  islands: saleTagIslands,
  menus: {
    // Tags are configuration: behind the gear, beside quotation templates (D15).
    'sale.tags': {
      parent: 'admin.sale',
      label: 'tag.title',
      path: '/admin/sales/tags',
      needs: 'sale.listTags',
      for: ['sale.saveTag'],
      sequence: 2003,
    },
  },
  routes: tagRoutes,
  fills: { 'backend:runtime': `{% island "sale.tag-modal" %}` },
  messages: tagMessages,
}
