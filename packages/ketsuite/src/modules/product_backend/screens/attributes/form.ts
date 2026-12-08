// The attribute form: one schema for the modal and for the server's rule.
//
// The modal's `save` command declares it (modal.tsx), so an empty name or a display type or
// variant policy outside the lists is refused on its field before anything is sent.
// `product.saveAttributeDraft` (product/attribute-draft.ts) applies the same rule again, because
// a request does not have to come from the modal; a change to one list is a change to both, and
// the group's test checks that they agree. The value rows (names, colours, price extras,
// duplicates, values in use) belong to the server.
//
// The schema validates the command's whole input, and a field it does not list is dropped, so
// every key the command sends is listed here.

import { defineFormSchema } from '@ketvietlab/ketjs-view'

export const ATTRIBUTE_DISPLAY_TYPES = ['radio', 'pills', 'select', 'color', 'multi'] as const
export const ATTRIBUTE_VARIANT_POLICIES = ['always', 'no_variant'] as const

export type AttributeFormValues = {
  id: string
  name: string
  displayType: string
  createVariant: string
  sequence: number
  values: unknown[]
}

export const attributeForm = defineFormSchema<AttributeFormValues>({
  fields: {
    id: { type: 'text', required: true },
    name: { type: 'text', required: true, trim: true },
    displayType: { type: 'text', required: true, oneOf: [...ATTRIBUTE_DISPLAY_TYPES] },
    createVariant: { type: 'text', required: true, oneOf: [...ATTRIBUTE_VARIANT_POLICIES] },
    sequence: { type: 'int' },
    values: { type: 'json' },
  },
  unknown: 'drop',
})
