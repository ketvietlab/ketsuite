// The input of the command behind each action, built from the posted form.
//
// Every command declares its input (the functions in ../../../sale, ../../../stock and
// ../../../pos) and KetJS refuses a key it does not declare, so the page sends exactly those:
// the record id and revision where the command wants them, the form's own fields, and the keys the
// form turns into the command's shapes (the grids into rows, the carrier into its id and modes).

import type { Route, Row, ServeContext, Translator } from '@ketvietlab/ketjs'
import { postedGridRows } from '../../../backend/edit-grid.ts'
import { collectionActions, type CollectionAction } from './forms.ts'

type Req = Parameters<Route>[1]

/** The commands that guard the record they change with the revision the form was drawn at. */
const REVISIONED: readonly CollectionAction[] = [
  'codPolicy',
  'configure',
  'approve',
  'rejectHandin',
  'reverse',
  'withdraw',
  'reject',
  'closeBank',
  'cod',
  'freight',
  'partial',
]
/** The commands that are about no record of their own: nothing but the form's fields goes. */
const WITHOUT_ID: readonly CollectionAction[] = ['qr', 'bindPos', 'undoMatch', 'configure', 'codPolicy']
/** The handin decisions are one command with three outcomes. */
const DECISION: Partial<Record<CollectionAction, string>> = {
  approve: 'approve',
  rejectHandin: 'reject',
  reverse: 'reverse',
}

export type ActionInput = { input: Row; errors: string[] }

/** The command input for `action`; `errors` lists what the form got wrong that the schema could not tell. */
export async function actionInput(
  ctx: ServeContext,
  url: URL,
  req: Req,
  _: Translator,
  action: CollectionAction,
  values: Record<string, string>,
  id: string,
): Promise<ActionInput> {
  const spec = collectionActions[action]
  const errors: string[] = []
  const input: Row = { id: values.id || id }
  if (REVISIONED.includes(action)) input.expectedRevision = Number(values.expectedRevision)
  for (const field of spec.fields.split(' ')) {
    const key = field.replace('?', '')
    if (values[key] != null && values[key] !== '') input[key] = values[key]
  }
  if (action === 'freight') input.requestId = values.requestId
  const rows = (name: 'lines' | 'allocations', pick: (row: Row) => Row) => {
    if (!values[name]) return
    const posted = postedGridRows(values[name])
    if (!posted) errors.push(_('sale.collection.error.allocation'))
    else input[name] = posted.map(pick)
  }
  rows('lines', (row) => ({ moveId: row.moveId, quantity: row.quantity }))
  rows('allocations', (row) => ({ collectionId: row.collectionId, amount: row.amount }))
  if (DECISION[action]) input.action = DECISION[action]
  if (action === 'cashMove') {
    const session = (await ctx.call('pos.getSession', { id: input.sessionId }, url, req)) as Row
    input.expectedRevision = session.revision
    input.actorId = ''
  }
  if (action === 'carrierModes') {
    input.id = input.carrierId
    delete input.carrierId
    input.codModes = String(input.codModes ?? '').split(',')
  }
  if (WITHOUT_ID.includes(action)) delete input.id
  return { input, errors }
}
