// What the viewer may do on the order, from the public functions the page calls: the live
// company, branch and grant checks stay authoritative, and a module that is not composed grants
// nothing.

import type { Row } from '@ketvietlab/ketjs'
import { orderWorkflowFunction } from '../../record/workflow.ts'
import { optionalRead } from '../../../backend/optional-read.ts'
import type { OrderRead } from './read.ts'

/** The `sale` functions the page offers as commands. */
const SALE_FUNCTIONS = [
  'previewWarnings',
  'getCatalogue',
  'listVariantMatrices',
  'getVariantMatrix',
  'setVariantMatrix',
  'saveCatalogueDraft',
  'getLineCosts',
  'listLinePricing',
  'listLinePrices',
  'createOrder',
  'copyOrder',
  'saveDeliveryPromise',
  'addLine',
  'applyLineGrid',
  'applyDiscount',
  'updatePrices',
  'setOrderBuyer',
  'getOrderTags',
  'setOrderTags',
  'getOrderSales',
  'setOrderSalesperson',
  'getTeamChoices',
  'listTeams',
  'setOptionalSections',
  'updateLine',
  'removeLine',
  'sendQuotation',
  'confirmOrder',
  'resetOrder',
  'syncDeliveries',
  'lockOrder',
  'cancelOrder',
  'createOrderInvoice',
  'getCustomerInvoice',
  'collectDeposit',
  'getOrderPayments',
  'recordOrderPayment',
  'requestOrderRefund',
  'cancelOrderPayment',
  'approveOrderRefund',
  'listPaymentMethods',
  'savePaymentMethod',
  'collectOrderPayment',
  'getCollectionWorkspace',
  'applyDeposit',
  'listOrderEvents',
]

type Manifest = Awaited<ReturnType<OrderRead['ctx']['live']>>

/** Functions of the optional modules, by the permission key the page reads. */
const MODULE_FUNCTIONS: Array<[module: string, prefix: string, keys: Record<string, string>]> = [
  [
    'sale_template',
    'sale_template.',
    {
      templateSave: 'saveSection',
      templateAdd: 'addSection',
      templateApply: 'applyQuotation',
      templateCreate: 'createQuotation',
      templateChoices: 'listChoices',
    },
  ],
  [
    'loyalty_sale',
    'loyalty_sale.',
    { benefitRead: 'getQuotationBenefits', benefitCode: 'applyCode', benefitApply: 'applyReward' },
  ],
]

export const orderPermissions = async (
  read: Pick<OrderRead, 'ctx' | 'url' | 'req'>,
  manifest: Manifest,
): Promise<Record<string, boolean>> => {
  const { ctx, url, req } = read
  const permissions = Object.fromEntries(
    await Promise.all(
      SALE_FUNCTIONS.map(async (name) => [
        name,
        await ctx.allows(
          name === 'confirmOrder' || name === 'cancelOrder'
            ? await orderWorkflowFunction(ctx, req, name)
            : `sale.${name}`,
          url,
          req,
        ),
      ]),
    ),
  )
  for (const [module, prefix, keys] of MODULE_FUNCTIONS)
    for (const [key, fn] of Object.entries(keys))
      permissions[key] = Boolean(manifest.modules[module]) && (await ctx.allows(prefix + fn, url, req))
  permissions.viewPicking = await ctx.allows('stock.getPicking', url, req)
  permissions.viewInvoice = await ctx.allows('account.getMove', url, req)
  permissions.viewProduction = await ctx.allows('manufacturing.getProduction', url, req)
  return permissions
}

export const quotationBenefits = (read: OrderRead): Promise<Row | null> =>
  !read.creating && read.permissions.benefitRead
    ? optionalRead<Row | null>(
        read.ctx,
        'loyalty_sale.getQuotationBenefits',
        { orderId: read.orderId },
        read.url,
        read.req,
        null,
      )
    : Promise.resolve(null)
