// The saved-filter form: one schema for the modal and for the server.
//
// The modal's `save` command declares it (modal.tsx), so an empty or over-long name is refused
// on its field before anything is sent. `product_backend.saveFilter` checks the name again
// (`saveOwnedSearch`), because a request does not have to come from the modal.

import { defineFormSchema } from '@ketvietlab/ketjs-view'

export const FILTER_NAME_MAX = 60

export type FilterFormValues = { name: string }

export const filterForm = defineFormSchema<FilterFormValues>({
  fields: { name: { type: 'text', required: true, maxLength: FILTER_NAME_MAX } },
})
