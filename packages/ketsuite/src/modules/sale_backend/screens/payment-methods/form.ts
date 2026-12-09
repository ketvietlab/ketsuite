// The payment method form: one schema for the modal and for the server.
//
// The modal's `save` command declares it (modal.tsx), so an empty journal is refused on its field
// before anything is sent. `sale.savePaymentMethod` (sale/payment-method/methods.ts) checks the
// journal again (an active cash or bank journal with a default account), because a request does
// not have to come from the modal.

import { defineFormSchema } from '@ketvietlab/ketjs-view'

export type PaymentMethodFormValues = { method: string; expectedRevisionId?: string; journalId: string }

export const paymentMethodForm = defineFormSchema<PaymentMethodFormValues>({
  fields: {
    method: { type: 'text', required: true },
    expectedRevisionId: { type: 'text' },
    journalId: { type: 'text', required: true },
  },
})
