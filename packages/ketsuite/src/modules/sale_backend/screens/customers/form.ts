// The customer forms: one schema each for the page and for the server.
//
// The page's `save` and `credit` commands declare them (page.tsx), so a blank name, a limit that
// is not an amount or an unknown tax kind is refused on its field before anything is sent.
// `sale.saveCustomer` and `sale.saveCustomerCredit` (sale/customer/customers.ts) check the same rules
// again, because a request does not have to come from the page; a change to one rule is a change
// to both.
//
// A schema validates the command's whole input and drops a key it does not list, so each lists
// every key its command sends: the id, the revision the form was read at, and the fields.
// A choice nobody made (no salesperson, no limit) is left out of the input, so it may be absent.

import { defineFormSchema } from '@ketvietlab/ketjs-view'

export const CUSTOMER_KINDS = ['person', 'company'] as const
export const BUYER_TAX_KINDS = ['standard', 'organisation'] as const

export type CustomerFormValues = {
  id: string
  expectedRevision: number
  kind: string
  name: string
  ref: string
  vat: string
  phone: string
  email: string
  salespersonId: string | null
  pricelistId: string | null
}

export const customerForm = defineFormSchema<CustomerFormValues>({
  fields: {
    id: { type: 'text', required: true },
    expectedRevision: { type: 'int', min: 0 },
    kind: { type: 'text', oneOf: CUSTOMER_KINDS },
    name: { type: 'text', required: true, trim: true, maxLength: 200 },
    ref: { type: 'text', empty: 'keep', maxLength: 64 },
    vat: { type: 'text', empty: 'keep', maxLength: 64 },
    phone: { type: 'text', empty: 'keep', maxLength: 64 },
    email: { type: 'text', empty: 'keep', maxLength: 200 },
    salespersonId: { type: 'text', nullable: true },
    pricelistId: { type: 'text', nullable: true },
  },
})

export type CustomerCreditFormValues = {
  partnerId: string
  expectedRevision: number
  creditLimit: string | null
  paymentTermId: string | null
  buyerTaxKind: string | null
}

export const customerCreditForm = defineFormSchema<CustomerCreditFormValues>({
  fields: {
    partnerId: { type: 'text', required: true },
    expectedRevision: { type: 'int', min: 0 },
    // An amount in digits with an optional fraction, as the domain reads it.
    creditLimit: { type: 'text', nullable: true, trim: true, pattern: /^\d+(\.\d+)?$/ },
    paymentTermId: { type: 'text', nullable: true },
    buyerTaxKind: { type: 'text', nullable: true, oneOf: BUYER_TAX_KINDS },
  },
})
