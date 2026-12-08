import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Ctx } from '@ketvietlab/ketjs'
import { runAssetBatchHandler } from '../packages/ketsuite/src/modules/account/asset-depreciation.ts'

test('monthly preparation claims the asset-period mutex before the shared posting policy', async () => {
  // Deterministic lock-order probe, not a PostgreSQL deadlock reproduction.
  // A locked policy ends execution before draft creation, so only the two mutexes are needed.
  const locks: string[] = []
  const period = { id: 'acme:2026-02', revision: 0, moveId: null, generation: 0 }
  const policy = { id: 'policy', companyId: 'acme', revision: 0, hardThrough: '2026-02-28' }
  const ctx = {
    scope: { company: 'acme' },
    tx: async (fn: (tx: Ctx) => Promise<unknown>) => fn(ctx as unknown as Ctx),
    db: {
      insertIfAbsent: async () => ({}),
      select: async (model: string) => {
        if (model === 'account.AssetDepreciationPeriod') return [period]
        if (model === 'account.PeriodPolicy') return [policy]
        throw new Error(`Unexpected read: ${model}`)
      },
      compareAndSet: async (model: string) => {
        locks.push(model)
        return { matched: true }
      },
    },
  }
  const result = await runAssetBatchHandler(ctx as unknown as Ctx, {
    id: 'prepare',
    idempotencyKey: 'prepare',
    month: '2026-02',
    cutoffDate: '2026-02-28',
  })
  assert.equal(result.ok, false)
  assert.match(JSON.stringify(result), /account.error.periodLocked/)
  assert.deepEqual(locks, ['account.AssetDepreciationPeriod', 'account.PeriodPolicy'])
})
