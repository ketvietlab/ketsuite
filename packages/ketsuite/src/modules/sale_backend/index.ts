import { defineModule } from '@ketvietlab/ketjs'
import { catalogueGroup } from './screens/catalogue/register.ts'
import { collectionsGroup } from './screens/collections/register.ts'
import { configurationGroup } from './configuration/register.ts'
import { customersGroup } from './screens/customers/register.ts'
import { composeGroups } from './group.ts'
import { invoiceGroup } from './screens/invoice/register.ts'
import { orderGroup } from './screens/order/register.ts'
import { analysisGroup } from './screens/analysis/register.ts'
import { overviewGroup } from './screens/overview/register.ts'
import { periodGroup } from './screens/period/register.ts'
import { policiesGroup } from './screens/policies/register.ts'
import { paymentMethodsGroup } from './screens/payment-methods/register.ts'
import { orderPaymentsMessages } from './screens/order-payments/words.ts'
import { paymentReconciliationRoutes } from './screens/payment-reconciliation/routes.ts'
import { tagsGroup } from './screens/tags/register.ts'
import { teamsGroup } from './screens/teams/register.ts'
import { ordersListGroup } from './screens/orders/register.ts'
import { quotationsGroup } from './screens/quotations/register.ts'
import { searchGroup } from './screens/search/register.ts'
import { warningsGroup } from './warnings/register.ts'

// The module only assembles its groups. Each group declares its own routes, islands, menus,
// joints, fills and words; a fill key several groups share is joined in this order.
const sale = composeGroups([
  collectionsGroup,
  overviewGroup,
  searchGroup,
  quotationsGroup,
  ordersListGroup,
  orderGroup,
  invoiceGroup,
  analysisGroup,
  periodGroup,
  customersGroup,
  configurationGroup,
  policiesGroup,
  catalogueGroup,
  warningsGroup,
  tagsGroup,
  paymentMethodsGroup,
  { messages: orderPaymentsMessages, routes: paymentReconciliationRoutes },
  teamsGroup,
])

export default defineModule({
  name: 'sale_backend',
  version: '0.1.0',
  depends: ['sale', 'backend', 'partner_backend'],
  assets: new URL('./client/', import.meta.url),
  islands: sale.islands,
  joints: sale.joints,
  functions: sale.functions,
  title: 'Bán hàng trong quản trị',
  summary: 'Báo giá, đơn bán, giao hàng và hoá đơn khách hàng.',
  category: 'Hệ thống',
  menus: sale.menus,
  routes: sale.routes,
  messages: sale.messages,
  fills: sale.fills,
})
