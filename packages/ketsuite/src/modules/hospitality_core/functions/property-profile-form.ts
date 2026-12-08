import { defineFormSchema } from '@ketvietlab/ketjs-view'
import { ACCOMMODATION_TYPES } from '../types.ts'

/** Native form shape only. Scope, catalogue validity, CAS and receipts stay in saveProperty. */
export const propertyProfileFormSchema = defineFormSchema({
  fields: {
    code: { type: 'text', required: true, trim: true },
    name: { type: 'text', required: true, trim: true },
    street1: { type: 'text', required: true, trim: true },
    accommodationType: { type: 'text', required: true, oneOf: ACCOMMODATION_TYPES },
    starRating: { type: 'int', min: 0, max: 5 },
    minimumGuestAge: { type: 'int', min: 0 },
    reservationEmail: { type: 'text', trim: true, maxLength: 254 },
    reservationPhone: { type: 'text', trim: true, maxLength: 64 },
  },
})
