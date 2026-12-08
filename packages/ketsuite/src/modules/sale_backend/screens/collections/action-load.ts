// What an action page reads before it draws or posts: the choices, the record the action is about
// and the form's first values.

import { randomUUID } from 'node:crypto'
import type { Route, Row, ServeContext } from '@ketvietlab/ketjs'
import type { CollectionAction } from './forms.ts'

type Req = Parameters<Route>[1]

const str = (value: unknown) => String(value ?? '')

/** The actions that work on a record that already exists: a missing one is a 404, not a blank form. */
const NEEDS_RECORD: readonly CollectionAction[] = [
  'cod',
  'freight',
  'partial',
  'approve',
  'rejectHandin',
  'reverse',
  'withdraw',
  'reject',
  'closeBank',
  'confirmTransfer',
  'approveCount',
]

export type ActionState = {
  choices: Row
  /** The record the action is about, when it is about one. */
  current: Row | undefined
  /** The id the command carries: the record's, or a fresh one that makes a retry safe. */
  id: string
}

/** The state of one action page, or `null` when the record it is about is not there. */
export async function loadAction(
  ctx: ServeContext,
  url: URL,
  req: Req,
  action: CollectionAction,
): Promise<ActionState | null> {
  const choices = (await ctx.call('sale.getCollectionChoices', {}, url, req)) as Row
  if (action === 'bindPos' || action === 'cashMove') {
    const configs = (await ctx.call('pos.listConfigs', {}, url, req)) as Row
    choices.configs = Array.isArray(configs) ? configs : (configs.rows ?? [])
  }
  const id = url.searchParams.get('id') ?? randomUUID()
  const rows = (name: string) => (choices[name] as Row[]).find((row) => row.id === id)
  let current: Row | undefined
  if (action === 'codPolicy') current = choices.policy as Row
  else if (action === 'cod' || action === 'freight' || action === 'partial')
    current = (await ctx.call('stock.getShipment', { id }, url, req)) as Row
  else if (action === 'configure')
    current = (choices.funds as Row[]).find((row) => row.id === url.searchParams.get('id'))
  else if (action === 'approve' || action === 'rejectHandin' || action === 'reverse')
    current = rows('handins')
  else if (action === 'withdraw' || action === 'reject' || action === 'closeBank')
    current = rows('collections')
  else if (action === 'confirmTransfer') current = rows('transfers')
  else if (action === 'approveCount') current = rows('counts')
  if (NEEDS_RECORD.includes(action) && !current) return null
  return { choices, current, id }
}

/** The values the form starts with: the record's own, the address's, and a fresh request id. */
export function startingValues(
  action: CollectionAction,
  state: ActionState,
  url: URL,
): Record<string, string> {
  const { choices, current, id } = state
  return {
    ...(current ? Object.fromEntries(Object.entries(current).map(([key, value]) => [key, str(value)])) : {}),
    id,
    transactionId: url.searchParams.get('transactionId') ?? '',
    requestId: randomUUID(),
    expectedRevision: str(current?.revision ?? 0),
    orderId: url.searchParams.get('orderId') ?? '',
    fundId: str(
      current?.fundId ??
        current?.collectionFundId ??
        url.searchParams.get('fundId') ??
        (choices.funds as Row[])[0]?.id,
    ),
    ...(action === 'configure' && !current ? { cashLimit: '0', differenceLimit: '50000' } : {}),
  }
}
