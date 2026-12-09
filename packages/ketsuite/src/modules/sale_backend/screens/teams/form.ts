// The team form: one schema for the modal and for the server.
//
// The modal's `save` command declares it (modal.tsx), so a blank or over-long name, a missing
// leader or a target that is not a whole number is refused on its field before anything is sent.
// `sale.saveTeam` (sale/team/teams.ts) checks the same rules again, because a request does not have
// to come from the modal; a change to one rule is a change to both.
//
// The schema validates the command's whole input, and a key it does not list is dropped, so
// every key `save` sends is listed here: the id, the revision (absent while creating) and the
// four fields the reader edits.

import { defineFormSchema } from '@ketvietlab/ketjs-view'

/** The most characters a team's name keeps (`saveTeam` counts the trimmed, NFC form). */
export const TEAM_NAME_MAX = 60

export type TeamFormValues = {
  id: string
  expectedRevisionId: string | null
  name: string
  leaderId: string
  memberIds: string[]
  monthlyTarget: string
}

export const teamForm = defineFormSchema<TeamFormValues>({
  fields: {
    id: { type: 'text', required: true },
    expectedRevisionId: { type: 'text', nullable: true },
    name: { type: 'text', required: true, trim: true, maxLength: TEAM_NAME_MAX },
    leaderId: { type: 'text', required: true, trim: true },
    memberIds: { type: 'array', items: { type: 'text' } },
    // A whole amount typed without separators; the domain parses it and refuses the rest.
    monthlyTarget: { type: 'text', empty: 'keep' },
  },
})
