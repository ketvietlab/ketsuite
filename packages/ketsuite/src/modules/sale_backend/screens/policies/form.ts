// The invoicing policy form: one schema for the modal and for the server.
//
// The modal's `save` command declares it (modal.tsx), so a policy outside the two choices
// is refused on its field before anything is sent. `sale.setInvoicePolicy` checks the same
// rule again, because a request does not have to come from the modal. The schema lists
// every key the command sends. An empty policy follows the company's sales settings.

import { defineFormSchema } from '@ketvietlab/ketjs-view'

export const INVOICE_POLICY_CHOICES = ['order', 'delivery'] as const

export type PolicyFormValues = {
  templateId: string
  invoicePolicy: '' | (typeof INVOICE_POLICY_CHOICES)[number]
  expectedRevisionId: string
}

export const policyForm = defineFormSchema<PolicyFormValues>({
  fields: {
    templateId: { type: 'text', required: true },
    invoicePolicy: { type: 'text', oneOf: ['', ...INVOICE_POLICY_CHOICES] },
    expectedRevisionId: { type: 'text', required: true },
  },
})
