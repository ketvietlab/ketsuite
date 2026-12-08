// The unit form: one schema for the modal and for the server.
//
// The modal's `save` command declares it (modal.tsx), so an empty or over-long name is refused
// on its field before anything is sent. The save route (command.ts) checks the same rule again
// with the same schema, because a request does not have to come from the modal. The quantity
// travels as the plain decimal the design system's number field puts in the form; the route
// reads it (and a typed one, in the reader's language) with `parseLocaleNumber`.

import { defineFormSchema } from '@ketvietlab/ketjs-view'

import { UNIT_NAME_MAX } from '../../../uom/limits.ts'

/** A unit's name is short: documents print it beside every quantity (`uom.createUnit` keeps it too). */
export { UNIT_NAME_MAX }

export const UNIT_FACTOR_MAX = 12

export type UnitFormValues = {
  id: string | null
  name: string
  referenceId: string
  factor: string
  active: boolean
}

export const unitForm = defineFormSchema<UnitFormValues>({
  fields: {
    id: { type: 'id', nullable: true },
    name: { type: 'text', required: true, trim: true, maxLength: UNIT_NAME_MAX },
    referenceId: { type: 'text', empty: 'keep' },
    factor: { type: 'text', empty: 'keep', maxLength: UNIT_FACTOR_MAX },
    active: { type: 'bool' },
  },
})
