import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Row, ServeContext, Translator } from '@ketvietlab/ketjs'
import { collectionFunctions } from '../packages/ketsuite/src/modules/sale/collection/collections-functions.ts'
import { deliveryFunctions } from '../packages/ketsuite/src/modules/stock/functions/delivery.ts'
import { branchFundFunctions } from '../packages/ketsuite/src/modules/pos/functions/branch-fund.ts'
import { cashFunctions } from '../packages/ketsuite/src/modules/pos/functions/cash.ts'
import { actionInput } from '../packages/ketsuite/src/modules/sale_backend/screens/collections/action-input.ts'
import {
  collectionActions,
  type CollectionAction,
} from '../packages/ketsuite/src/modules/sale_backend/screens/collections/forms.ts'
import { collectionBackendMessages } from '../packages/ketsuite/src/modules/sale_backend/screens/collections/words.ts'

const functions: Record<string, Record<string, { input?: Record<string, string> }>> = {
  sale: collectionFunctions as never,
  stock: deliveryFunctions as never,
  pos: { ...branchFundFunctions, ...cashFunctions } as never,
}
const declared = (fn: string) => {
  const [module, name] = fn.split('.')
  return functions[module!]![name!]!.input!
}
const grid = (values: Row) =>
  JSON.stringify({ added: [{ id: 'row', index: 0, values }], removed: [], order: [] })
const translate = ((key: string) => key) as Translator
// The commands the pages post: the page answers a session's revision from `pos.getSession`.
const ctx = { call: async () => ({ revision: 4 }) } as unknown as ServeContext
const url = new URL('http://ket.local/admin/sales/collections')

/** What a person fills in: every field of the action's form, and what the page itself adds. */
function posted(action: CollectionAction): Record<string, string> {
  const values: Record<string, string> = { id: 'record-1', requestId: 'request-1', expectedRevision: '3' }
  for (const field of collectionActions[action].fields.split(' ')) {
    const name = field.replace('?', '')
    values[name] =
      name === 'lines'
        ? grid({ moveId: 'move', quantity: '1' })
        : name === 'allocations'
          ? grid({ collectionId: 'collection', amount: '5' })
          : name === 'date'
            ? '2026-11-04'
            : name === 'codModes'
              ? 'carrier,advance'
              : /amount|returnFee|Limit|actualBalance/u.test(name)
                ? '5'
                : `${name}-1`
  }
  return values
}

for (const action of Object.keys(collectionActions) as CollectionAction[])
  test(`collections action ${action}: the command gets every input it declares and nothing else`, async () => {
    const spec = collectionActions[action]
    const values = posted(action)
    const { input, errors } = await actionInput(ctx, url, {} as never, translate, action, values, 'record-1')
    assert.deepEqual(errors, [])
    const wanted = declared(spec.fn)
    const extra = Object.keys(input).filter((key) => !(key in wanted))
    assert.deepEqual(extra, [], `${spec.fn} does not declare ${extra.join(', ')}`)
    const missing = Object.entries(wanted)
      .filter(([key, type]) => !type.endsWith('?') && !(key in input))
      .map(([key]) => key)
    assert.deepEqual(missing, [], `${spec.fn} needs ${missing.join(', ')}`)
  })

test('collections words: every action and field has a Vietnamese and an English message', () => {
  const { vi, en } = collectionBackendMessages
  assert.deepEqual(Object.keys(vi), Object.keys(en))
  for (const [action, spec] of Object.entries(collectionActions))
    for (const key of [action, ...spec.fields.split(' ').map((field) => field.replace('?', ''))])
      assert.ok(`collection.${key}` in vi, `no message for ${key}`)
})
