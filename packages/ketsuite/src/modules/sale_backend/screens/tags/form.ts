// The sales tag form: one schema for the modal and for the server.
//
// The modal's `save` command declares it (modal.tsx), so an empty or over-long name is
// refused on its field before anything is sent. `sale.saveTag` (sale/tag/tags.ts) checks the
// same rule again (name required, at most 30 characters), because a request does not have
// to come from the modal. The schema lists every key the command sends; the revision is
// absent while a tag is created.

import { defineFormSchema } from '@ketvietlab/ketjs-view'

export const TAG_NAME_MAX = 30

export type TagFormValues = { id: string; expectedRevisionId?: string; name: string }

/** The name goes as typed: trimming and uniqueness belong to the domain function. */
export const tagForm = defineFormSchema<TagFormValues>({
  fields: {
    id: { type: 'text', required: true },
    expectedRevisionId: { type: 'text' },
    name: { type: 'text', required: true, maxLength: TAG_NAME_MAX },
  },
})
