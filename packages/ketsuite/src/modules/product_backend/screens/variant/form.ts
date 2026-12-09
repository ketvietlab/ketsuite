// The variant's General form: one schema for the browser and the server.
//
// The page's `save` command declares it (page.tsx), so a number that is not a number is
// refused on its field before anything is sent; the route checks the same schema again
// (routes.ts), because a request does not have to come from the page.

import { defineFormSchema } from '@ketvietlab/ketjs-view'

/** An empty field is sent as it is: the route reads it as "clear" or as zero. */
const text = { type: 'text', empty: 'keep' } as const
const decimal = { type: 'decimal', empty: 'keep' } as const

export type VariantFormValues = {
  defaultCode?: string
  barcode?: string
  weight?: string
  volume?: string
  /** Present only for a viewer who reads costs; absent, the cost is left as saved. */
  standardPrice?: string
  uomId?: string
  uomBarcode?: string
}

export const variantForm = defineFormSchema<VariantFormValues>({
  fields: {
    defaultCode: text,
    barcode: text,
    weight: decimal,
    volume: decimal,
    standardPrice: decimal,
    uomId: text,
    uomBarcode: text,
  },
})

/** The fields the form posted; one it did not render stays out of the input. */
export const variantFormInput = (form: FormData): Record<string, unknown> =>
  Object.fromEntries(
    Object.keys(variantForm.fields).flatMap((field) => {
      const value = form.get(field)
      return typeof value === 'string' ? [[field, value]] : []
    }),
  )
