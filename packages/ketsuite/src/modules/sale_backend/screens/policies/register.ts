import type { SaleGroup } from '../../group.ts'
import { salePolicyIslands } from './islands.ts'
import { policyRoutes } from './routes.ts'
import { policyMessages } from './words.ts'

export const policiesGroup: SaleGroup = {
  islands: salePolicyIslands,
  menus: {
    // Product invoicing policies are configuration: behind the gear, after sales teams (D21).
    'sale.policies': {
      parent: 'admin.sale',
      label: 'policy.title',
      path: '/admin/sales/invoicing-policies',
      needs: 'sale.listInvoicePolicies',
      for: ['sale.setInvoicePolicy'],
      sequence: 2005,
    },
  },
  routes: policyRoutes,
  fills: { 'backend:runtime': `{% island "sale.invoice-policy-modal" %}` },
  messages: policyMessages,
}
