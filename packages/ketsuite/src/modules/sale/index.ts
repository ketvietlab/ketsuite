// Assembly only — each concern lives in its own folder.

import { addLineCommandHandler } from './line/lines-functions.ts'
import { lineEditFunctions } from './line/line-edit-functions.ts'
import { defineModule } from '@ketvietlab/ketjs'
import { productSalesFunctions } from './pricing/product-sales.ts'
import { functions } from './functions/index.ts'
import { messages } from './messages.ts'
import { models } from './models.ts'
import { relations } from './relations.ts'
import { reportFunctions, reports } from './report/reports.ts'
import { withOrderHistory } from './order/order-history.ts'

export default defineModule({
  name: 'sale',
  version: '0.1.2',
  optional: ['storage', 'mail_transport'],
  depends: ['company', 'partner', 'user', 'product', 'uom', 'pricing', 'stock', 'account'],
  title: 'Bán hàng',
  summary: 'Báo giá, đơn bán, giao hàng và hoá đơn khách hàng.',
  category: 'Bán hàng',
  models,
  extend: {
    'product.Template': { invoicePolicy: 'text?' },
    'stock.Move': { saleLineId: 'ref:sale.OrderLine?' },
    'account.Move': { collectionOwned: 'bool?' },
    'account.MoveLine': { saleLineId: 'ref:sale.OrderLine?' },
  },
  relations,
  functions: withOrderHistory({
    ...functions,
    addLine: { ...functions.addLine!, handler: addLineCommandHandler },
    ...reportFunctions,
    ...lineEditFunctions,
    ...productSalesFunctions,
  }),
  reports,
  messages,
})
export { SALE_STATES, SALE_INVOICE_STATUSES, INVOICE_POLICIES } from './functions/index.ts'
export { QUOTATION_CHANNELS, recipientFits, sendQuotationTo } from './order/quotation-send.ts'
