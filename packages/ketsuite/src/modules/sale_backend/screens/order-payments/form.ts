import { defineFormSchema } from '@ketvietlab/ketjs-view'

const required = { type: 'text', required: true } as const

export const collectPaymentForm = defineFormSchema({
  fields: {
    kind: required,
    basis: required,
    value: { type: 'decimal', required: true, min: 0 },
    method: required,
    date: required,
    reference: { type: 'text' },
    note: { type: 'text' },
  },
})

export const refundPaymentForm = defineFormSchema({
  fields: {
    sourceId: required,
    amount: { type: 'decimal', required: true, min: 0 },
    method: required,
    reason: required,
  },
})

export const paymentReasonForm = defineFormSchema({ fields: { reason: required } })
