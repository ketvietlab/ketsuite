import { warningFunctions } from '../warning/warnings-functions.ts'
import { collectionFunctions } from '../collection/collections-functions.ts'
import { customerFunctions } from '../customer/customers-functions.ts'
import { paymentMethodFunctions } from '../payment-method/functions.ts'
import { orderPaymentFunctions } from '../order-payment/order-payment-functions.ts'
import { tagFunctions } from '../tag/tags-functions.ts'
import { teamFunctions } from '../team/teams-functions.ts'
import { filterFunctions } from '../order/filters-functions.ts'
import { analysisFunctions } from '../report/analysis-functions.ts'
import { depositsFunctions } from '../invoice/deposits-functions.ts'
import { copyFunctions } from '../order/copy-functions.ts'
import { discountFunctions } from '../pricing/discounts-functions.ts'
import { variantMatrixFunctions } from '../line/variant-matrix-functions.ts'
import { catalogueDraftFunctions } from '../catalogue/draft-functions.ts'
import { catalogueQuantityFunctions } from '../catalogue/quantity-functions.ts'
import { catalogueFunctions } from '../catalogue/catalogue-functions.ts'
import { linePricingFunctions } from '../pricing/line-pricing-functions.ts'
import { sectionFunctions } from '../line/sections-functions.ts'
import { configurationFunctions } from '../configuration/configuration-functions.ts'
import { deliveryPromiseFunctions } from '../delivery/delivery-promise-functions.ts'
import { lineCostsFunctions } from '../line/line-costs-functions.ts'
import { lineGridFunctions } from '../line/line-grid-functions.ts'
import { lineUnitsFunctions } from '../line/line-units-functions.ts'
import type { FnSpec } from '@ketvietlab/ketjs'
import { policiesFunctions } from '../invoice/policies-functions.ts'
import { queriesFunctions } from '../order/queries-functions.ts'
import { ordersFunctions } from '../order/orders-functions.ts'
import { linesFunctions } from '../line/lines-functions.ts'
import { deliveriesFunctions } from '../delivery/deliveries-functions.ts'
import { invoicesFunctions } from '../invoice/invoices-functions.ts'
import { orderHistoryFunctions } from '../order/order-history.ts'

export { SALE_STATES, SALE_INVOICE_STATUSES, INVOICE_POLICIES } from './shared.ts'

export function assembleSaleFunctions(groups: readonly Record<string, FnSpec>[]): Record<string, FnSpec> {
  const functions: Record<string, FnSpec> = {}
  for (const group of groups)
    for (const [key, spec] of Object.entries(group)) {
      if (Object.hasOwn(functions, key)) throw new Error(`Duplicate sale function: ${key}`)
      functions[key] = spec
    }
  return functions
}

export const functions = assembleSaleFunctions([
  collectionFunctions,
  warningFunctions,
  customerFunctions,
  tagFunctions,
  paymentMethodFunctions,
  orderPaymentFunctions,
  teamFunctions,
  filterFunctions,
  analysisFunctions,
  depositsFunctions,
  copyFunctions,
  discountFunctions,
  variantMatrixFunctions,
  deliveryPromiseFunctions,
  lineCostsFunctions,
  lineUnitsFunctions,
  linePricingFunctions,
  catalogueFunctions,
  catalogueQuantityFunctions,
  catalogueDraftFunctions,
  lineGridFunctions,
  sectionFunctions,
  policiesFunctions,
  configurationFunctions,
  queriesFunctions,
  ordersFunctions,
  linesFunctions,
  deliveriesFunctions,
  invoicesFunctions,
  orderHistoryFunctions,
])
