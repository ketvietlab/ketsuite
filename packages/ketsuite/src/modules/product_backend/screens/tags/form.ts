// The tag form: one schema for the modal and for the server.
//
// The modal's `save` command declares it (modal.tsx), so an empty or over-long name is
// refused on its field before anything is sent. `product.saveTag` checks the same rule
// again (name required, at most TAG_NAME_MAX characters), because a request does not have
// to come from the modal.

import { defineFormSchema } from '@ketvietlab/ketjs-view'

export const TAG_NAME_MAX = 30

export type TagFormValues = { name: string }

/** The name goes as typed: trimming and uniqueness belong to the domain function. */
export const tagForm = defineFormSchema<TagFormValues>({
  fields: { name: { type: 'text', required: true, maxLength: TAG_NAME_MAX } },
})
