// The quotation's create form: one schema for the page and for the server.
//
// The page's `create` command declares it (commands.ts), so a missing customer or warehouse, or a
// shipping policy nobody offers, is refused on its field before anything is sent. `sale.createOrder`
// (sale/order/orders-functions.ts) checks the same rules again, because a request does not have to come
// from the page; a change to one rule is a change to both.
//
// A schema validates the command's whole input and drops a key it does not list, so this lists
// every key the command sends. A choice nobody made (no pricelist, no term, no salesperson) is left
// out of the input, so it may be absent.

import { defineFormSchema } from '@ketvietlab/ketjs-view'

export const SHIPPING_POLICIES = ['direct', 'one'] as const

export type OrderCreateValues = {
  id: string
  partnerId: string
  warehouseId: string
  pricelistId?: string
  paymentTermId?: string
  clientOrderRef?: string
  dateOrder?: string
  validityDate?: string
  commitmentDate?: string
  shippingPolicy?: string
  notes?: string
  userId?: string
  teamId?: string
}

export const orderCreateForm = defineFormSchema<OrderCreateValues>({
  fields: {
    id: { type: 'text', required: true },
    partnerId: { type: 'text', required: true },
    warehouseId: { type: 'text', required: true },
    pricelistId: { type: 'text' },
    paymentTermId: { type: 'text' },
    clientOrderRef: { type: 'text', maxLength: 200 },
    dateOrder: { type: 'text' },
    validityDate: { type: 'text' },
    commitmentDate: { type: 'text' },
    shippingPolicy: { type: 'text', oneOf: SHIPPING_POLICIES },
    notes: { type: 'text' },
    userId: { type: 'text' },
    teamId: { type: 'text' },
  },
})

export type DepositValues = {
  id: string
  orderId: string
  journalId: string
  receivableAccountId: string
  date?: string
  memo?: string
  percent?: string
  amount?: string
}

/** The keys both deposit forms send; the page names the money by the mode the reader chose. */
const depositFields = {
  id: { type: 'text', required: true },
  orderId: { type: 'text', required: true },
  journalId: { type: 'text', required: true },
  receivableAccountId: { type: 'text', required: true },
  date: { type: 'text' },
  memo: { type: 'text' },
} as const

/**
 * The deposit dialog, by percent: `sale.collectDeposit` (sale/invoice/deposits-functions.ts) checks
 * the same rules again. A required control left empty and a percentage out of range are refused
 * together, each on its field, the moment the reader presses Collect. The function still refuses
 * exactly zero, which its own sentence explains.
 */
export const depositPercentForm = defineFormSchema<DepositValues>({
  fields: {
    ...depositFields,
    percent: { type: 'decimal', required: true, min: 0, max: 100 },
    amount: { type: 'decimal' },
  },
})

/** The deposit dialog, by amount. */
export const depositAmountForm = defineFormSchema<DepositValues>({
  fields: {
    ...depositFields,
    percent: { type: 'decimal' },
    amount: { type: 'decimal', required: true, min: 0 },
  },
})
