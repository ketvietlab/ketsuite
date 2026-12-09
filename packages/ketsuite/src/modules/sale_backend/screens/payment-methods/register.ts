import type { SaleGroup } from '../../group.ts'
import { salePaymentMethodIslands } from './islands.ts'
import { paymentMethodRoutes } from './routes.ts'
import { paymentMethodMessages } from './words.ts'

export const paymentMethodsGroup: SaleGroup = {
  islands: salePaymentMethodIslands,
  menus: {
    // Payment methods are accounting's configuration: behind the gear, beside the tags.
    'sale.paymentMethods': {
      parent: 'admin.sale',
      label: 'paymentMethod.title',
      path: '/admin/sales/payment-methods',
      needs: 'sale.listPaymentMethods',
      for: ['sale.savePaymentMethod'],
      sequence: 2006,
    },
  },
  routes: paymentMethodRoutes,
  fills: { 'backend:runtime': `{% island "sale.payment-method-modal" %}` },
  messages: paymentMethodMessages,
}
