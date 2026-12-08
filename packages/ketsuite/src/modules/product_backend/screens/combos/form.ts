// The combo form: one schema for the modal and for the server.
//
// The modal's `save` command declares it (modal.tsx), so an empty or over-long name is
// refused on its field before anything is sent. `product.saveCombo` checks the same rule
// again (name required, at most COMBO_NAME_MAX characters), because a request does not have
// to come from the modal. The items grid is not a plain field: its structure is read by
// `postedComboItems` and every product and price is checked by the server.

import { defineFormSchema } from '@ketvietlab/ketjs-view'

export const COMBO_NAME_MAX = 40

export type ComboFormValues = { name: string }

/** The name goes as typed: trimming and uniqueness belong to the domain function. */
export const comboForm = defineFormSchema<ComboFormValues>({
  fields: { name: { type: 'text', required: true, maxLength: COMBO_NAME_MAX } },
})
