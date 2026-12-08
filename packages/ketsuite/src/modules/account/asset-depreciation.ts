import { defineFn } from '@ketvietlab/ketjs'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { DraftMoveBoundaryError, insertDraftMove } from './draft-moves.ts'
import { ledgerOf } from './ledger.ts'
import { claimPostingPeriod } from './period.ts'
import { postMoveById } from './posting.ts'
import { Refusal, refused } from './validation.ts'
import {
  ASSET_DEPRECIATION_SOURCE,
  assetDepreciationEffects,
  assetMonth,
  assetMonthEnd,
  claimAssetPeriod,
  claimDepreciationAsset,
  depreciationLines,
} from './asset-depreciation-ledger.ts'

async function prepareMonth(
  ctx: Ctx,
  month: string,
  period: Row,
): Promise<{ id: string | null; processed: number }> {
  const all = (await ctx.db.select('account.AssetScheduleLine', { companyId: ctx.scope.company })).filter(
    (line) => assetMonth(line.accountingDate) === month,
  )
  const assets = new Map<string, Row>()
  for (const id of [...new Set(all.map((line) => String(line.assetId)))].sort())
    assets.set(id, await claimDepreciationAsset(ctx, id))
  const due = all.filter((line) => {
    const asset = assets.get(String(line.assetId))!
    return (
      asset.state === 'running' &&
      asset.scheduleVersion === line.scheduleVersion &&
      ['planned', 'draft'].includes(String(line.state))
    )
  })
  const existing = period.moveId ? (await ctx.db.select('account.Move', { id: period.moveId }))[0] : null
  if (all.some((line) => line.state === 'posted') || existing?.state === 'posted')
    throw new Refusal('assetPeriodPosted')
  if (due.some((line) => line.moveId && line.moveId !== period.moveId))
    throw new Refusal('assetScheduleConflict')
  if (existing && (existing.state !== 'draft' || existing.sourceModule !== ASSET_DEPRECIATION_SOURCE))
    throw new Refusal('assetPeriodChanged')

  let generation = Number(period.generation)
  if (existing) {
    const current = all.filter((line) => line.moveId === existing.id)
    const wanted = due.length ? await depreciationLines(ctx, due, String(existing.id)) : []
    const items = await ctx.db.select('account.MoveLine', { moveId: existing.id })
    const category = due.length
      ? (
          await ctx.db.select('account.AssetCategory', {
            id: assets.get(String(due[0]!.assetId))!.categoryId,
          })
        )[0]
      : null
    if (
      existing.journalId === category?.journalId &&
      current.length === due.length &&
      due.every((line) => line.moveId === existing.id) &&
      items.length === wanted.length &&
      wanted.every((line) =>
        items.some(
          (item) =>
            item.id === line.id &&
            item.accountId === line.accountId &&
            item.debit === line.debit &&
            item.credit === line.credit,
        ),
      )
    )
      return { id: String(existing.id), processed: due.length }
    // Retain the superseded draft as history; only the replacement can reach the ledger.
    await ctx.db.update('account.Move', { id: existing.id }, { state: 'cancel' })
    for (const line of current)
      await ctx.db.update('account.AssetScheduleLine', { id: line.id }, { state: 'planned', moveId: null })
    generation += 1
  }
  if (!due.length) {
    await ctx.db.update(
      'account.AssetDepreciationPeriod',
      { id: period.id },
      {
        moveId: null,
        generation,
        revision: Number(period.revision) + 1,
      },
    )
    return { id: null, processed: 0 }
  }
  const id = `asset:period:${String(period.id)}:${generation}`
  const lines = await depreciationLines(ctx, due, id)
  const category = (
    await ctx.db.select('account.AssetCategory', { id: assets.get(String(due[0]!.assetId))!.categoryId })
  )[0]!
  const { currency } = await ledgerOf(ctx)
  const date = assetMonthEnd(month)
  await insertDraftMove(ctx, {
    move: {
      id,
      name: id,
      ref: `KH/${month}`,
      date: `${date}T00:00:00.000Z`,
      accountingDate: date,
      documentDate: date,
      journalId: category.journalId,
      moveType: 'entry',
      state: 'draft',
      paymentState: 'paid',
      currency,
      sourceModule: ASSET_DEPRECIATION_SOURCE,
    },
    lines,
  })
  for (const line of due)
    await ctx.db.update('account.AssetScheduleLine', { id: line.id }, { state: 'draft', moveId: id })
  await ctx.db.update(
    'account.AssetDepreciationPeriod',
    { id: period.id },
    {
      moveId: id,
      generation,
      revision: Number(period.revision) + 1,
    },
  )
  return { id, processed: due.length }
}

export async function runAssetBatchHandler(ctx: Ctx, args: Row) {
  try {
    return await ctx.tx(async (tx) => {
      if (args.month != null) {
        const month = String(args.month)
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || args.cutoffDate !== assetMonthEnd(month))
          throw new Refusal('accountingDateInvalid')
        // Match posting/reversal: claim the company/month before the period policy.
        // Holding policy while waiting for month would deadlock a concurrent poster.
        const period = await claimAssetPeriod(tx, month)
        const locked = await claimPostingPeriod(tx, {
          accountingDate: String(args.cutoffDate),
          moveType: 'entry',
          journalType: 'general',
          hasTax: false,
        })
        if (locked?.scope === 'kind')
          throw new Refusal('periodKindLocked', { dateFrom: locked.dateFrom, dateTo: locked.dateTo })
        if (locked) throw new Refusal('periodLocked', locked)
        const current = period.moveId ? (await tx.db.select('account.Move', { id: period.moveId }))[0] : null
        if (current?.state === 'posted')
          return {
            ok: true,
            id: args.id,
            duplicate: true,
            state: 'completed',
            artifact: { created: [current.id], processed: 0, remaining: 0, cutoffDate: args.cutoffDate },
          }
        const result = await prepareMonth(tx, month, period)
        return {
          ok: true,
          id: args.id,
          duplicate: Boolean(current && result.id === current.id),
          state: 'completed',
          artifact: {
            created: result.id ? [result.id] : [],
            processed: result.processed,
            remaining: 0,
            cutoffDate: args.cutoffDate,
          },
        }
      }
      const held = (await tx.db.select('account.AssetBatchRun', { idempotencyKey: args.idempotencyKey }))[0]
      if (held) {
        if (held.cutoffDate !== args.cutoffDate) throw new Refusal('assetBatchReused')
        return { ok: true, id: held.id, duplicate: true, state: held.state, artifact: held.artifact }
      }
      const run = await tx.db.insertIfAbsent('account.AssetBatchRun', {
        id: args.id,
        idempotencyKey: args.idempotencyKey,
        cutoffDate: args.cutoffDate,
        activeLockKey: null,
        state: 'running',
        progress: 0,
        checkpoint: null,
        cancelRequested: false,
        artifact: null,
        createdAt: new Date().toISOString(),
        completedAt: null,
      })
      if (!('dryRun' in run) && !run.inserted) {
        const other = (
          await tx.db.select('account.AssetBatchRun', { idempotencyKey: args.idempotencyKey })
        )[0]
        if (!other || other.cutoffDate !== args.cutoffDate) throw new Refusal('assetBatchReused')
        return { ok: true, id: other.id, duplicate: true, state: other.state, artifact: other.artifact }
      }
      const active = new Set(
        (await tx.db.select('account.Asset', { state: 'running', companyId: tx.scope.company })).map(
          (a) => a.id,
        ),
      )
      const candidates = (
        await tx.db.select('account.AssetScheduleLine', { companyId: tx.scope.company })
      ).filter(
        (line) =>
          ((active.has(line.assetId) && line.state === 'planned') || line.state === 'draft') &&
          assetMonthEnd(assetMonth(line.accountingDate)) <= String(args.cutoffDate),
      )
      const months = [...new Set(candidates.map((line) => assetMonth(line.accountingDate)))].sort()
      const limit = Math.max(1, Math.min(Number(args.batchSize ?? 100), 500))
      const selected: string[] = []
      let count = 0
      for (const month of months) {
        if (count >= limit) break
        selected.push(month)
        count += candidates.filter((line) => assetMonth(line.accountingDate) === month).length
      }
      // Acquire all months before any asset, in a stable order across batch requests.
      const periods = new Map<string, Row>()
      for (const month of selected) periods.set(month, await claimAssetPeriod(tx, month))
      const created: string[] = []
      let processed = 0
      for (const month of selected) {
        const result = await prepareMonth(tx, month, periods.get(month)!)
        if (result.id) created.push(result.id)
        processed += result.processed
      }
      const remaining = candidates.filter(
        (line) => !selected.includes(assetMonth(line.accountingDate)),
      ).length
      const state = remaining > 0 ? 'checkpointed' : 'completed'
      const artifact = { created, processed, remaining, cutoffDate: args.cutoffDate }
      await tx.db.update(
        'account.AssetBatchRun',
        { id: args.id },
        {
          state,
          progress: processed,
          checkpoint: selected.at(-1) ?? null,
          artifact,
          completedAt: new Date().toISOString(),
        },
      )
      return { ok: true, id: args.id, duplicate: false, state, artifact }
    })
  } catch (error) {
    if (error instanceof DraftMoveBoundaryError)
      return {
        ok: false,
        errors: [{ field: error.field, code: 'account.error.assetPeriodAccounts', message: error.message }],
      }
    return refused('cutoffDate', error)
  }
}

export const runAssetBatchFunction = defineFn({
  input: { id: 'id', idempotencyKey: 'text', cutoffDate: 'date', batchSize: 'int?', month: 'text?' },
  effects: [
    ...assetDepreciationEffects,
    'read:account.PeriodPolicy',
    'write:account.PeriodPolicy',
    'read:account.AssetBatchRun',
    'write:account.AssetBatchRun',
    'read:account.Journal',
    'read:account.Account',
    'read:company.Company',
    'read:account.Move',
    'write:account.Move',
    'read:account.MoveLine',
    'write:account.MoveLine',
  ],
  idempotent: true,
  agent: true,
  handler: runAssetBatchHandler,
})

/** Existing line command posts the entire monthly move in one transaction. */
export async function postDepreciationSchedule(ctx: Ctx, line: Row, move: Row, expectedRevision?: unknown) {
  let refusal: Record<string, unknown> | null = null
  const abort = new Error('depreciation posting refused')
  try {
    return await ctx.tx(async (tx) => {
      await claimAssetPeriod(tx, assetMonth(move.accountingDate))
      const current = (await tx.db.select('account.AssetScheduleLine', { id: line.id }))[0]
      if (current?.state === 'posted')
        return { ok: true, id: current.id, moveId: current.moveId, existing: true }
      if (current?.state !== 'draft' || current.moveId !== move.id) throw new Refusal('assetPeriodChanged')
      const posted = await postMoveById(tx, move.id, expectedRevision, { inTransaction: true })
      if (posted.ok !== true) {
        refusal = posted
        throw abort
      }
      return { ok: true, id: current.id, moveId: current.moveId, existing: false }
    })
  } catch (error) {
    if (error === abort) return refusal!
    return refused('id', error)
  }
}
