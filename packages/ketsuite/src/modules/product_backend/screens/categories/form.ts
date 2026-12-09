// The category form: one schema for the modal and for the server.
//
// The modal's `save` command declares it (modal.tsx), so an over-long, slashed or blank name
// is refused on its field before anything is sent. `writeCategory` (product/category-write.ts)
// checks the same rule again (name required, at most CATEGORY_NAME_MAX characters, no "/"),
// because a request does not have to come from the modal. Uniqueness under the parent and the
// parent tree belong to the domain function.
//
// The schema validates the command's whole input, and a field it does not list is dropped, so
// every key the command sends is listed here. The name is absent from the input of a viewer who
// may set accounts but not rename (an accountant); absent is allowed, blank is not.

import { defineFormSchema } from '@ketvietlab/ketjs-view'

export const CATEGORY_NAME_MAX = 40

export type CategoryFormValues = {
  id: string
  expectedRevision: string | null
  name: string
  parentId: string | null
  incomeAccountId: string | null
  expenseAccountId: string | null
}

/** Text goes as typed: trimming and uniqueness belong to the domain function. */
export const categoryForm = defineFormSchema<CategoryFormValues>({
  fields: {
    id: { type: 'text' },
    expectedRevision: { type: 'text', nullable: true },
    // The client counts the typed text; the server trims first, so padded names can be stricter here.
    name: { type: 'text', maxLength: CATEGORY_NAME_MAX, pattern: /^[^/]*$/ },
    parentId: { type: 'text', nullable: true },
    incomeAccountId: { type: 'text', nullable: true },
    expenseAccountId: { type: 'text', nullable: true },
  },
  validate: (_values, raw) =>
    'name' in raw && !String(raw.name ?? '').trim()
      ? { field: 'name', code: 'required', messageKey: 'validation.required' }
      : true,
})
