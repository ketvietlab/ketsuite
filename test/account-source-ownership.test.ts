import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { addMoveLineHandler } from '../packages/ketsuite/src/modules/account/functions/moves.ts'
import {
  cancelMoveHandler,
  reverseMoveHandler,
} from '../packages/ketsuite/src/modules/account/functions/posting.ts'

test('costing refuses line additions and source ownership refuses cancellation and reversal', async () => {
  for (const sourceModule of ['costing', 'external.document']) {
    let state = 'draft'
    const ctx = {
      tx: async () => {
        throw new Error('source-owned manual changes must stop before a transaction')
      },
      db: {
        select: async (model: string) => {
          assert.equal(model, 'account.Move', 'ownership must be checked before reading or writing lines')
          return [{ id: 'owned', state, sourceModule, revision: 0 }]
        },
      },
    } as unknown as Ctx
    if (sourceModule === 'costing') {
      const added = await addMoveLineHandler(ctx, { id: 'line', moveId: 'owned' })
      assert.equal(added.ok, false)
    }
    const cancelled = await cancelMoveHandler(ctx, { id: 'owned' })
    assert.equal(cancelled.ok, false)
    state = 'posted'
    const reversed = await reverseMoveHandler(ctx, { id: 'owned', reversalId: 'reversal' })
    assert.equal((reversed as Row).ok, false)
  }
})
