import type { Ctx, Row } from '@ketvietlab/ketjs'
import { ledgerOf } from './ledger.ts'
import { minorText, moneyMinor } from './money.ts'
import { Refusal } from './validation.ts'

export const ASSET_DEPRECIATION_SOURCE = 'account.asset'
export const assetDepreciationEffects = [
  'read:account.AssetDepreciationPeriod',
  'write:account.AssetDepreciationPeriod',
  'read:account.AssetScheduleLine',
  'write:account.AssetScheduleLine',
  'read:account.Asset',
  'write:account.Asset',
  'read:account.AssetCategory',
  'write:account.AssetEvent',
]
export const assetMonth = (date: unknown): string => String(date).slice(0, 7)
export const assetPeriodId = (ctx: Ctx, month: string): string => {
  if (!ctx.scope.company) throw new Error('accounting requires an active company')
  return `${ctx.scope.company}:${month}`
}
export const assetMonthEnd = (period: string): string => {
  const [year, month] = period.split('-').map(Number)
  const day = new Date(Date.UTC(year!, month!, 0)).getUTCDate()
  return `${period}-${String(day).padStart(2, '0')}`
}

/** The company/month row serializes preparation, posting and reversal. */
export async function claimAssetPeriod(ctx: Ctx, month: string): Promise<Row> {
  // Model ids are tenant-wide primary keys even for company-scoped rows.
  const id = assetPeriodId(ctx, month)
  await ctx.db.insertIfAbsent('account.AssetDepreciationPeriod', {
    id,
    moveId: null,
    generation: 0,
    revision: 0,
  })
  const period = (await ctx.db.select('account.AssetDepreciationPeriod', { id }))[0]!
  const claimed = await ctx.db.compareAndSet(
    'account.AssetDepreciationPeriod',
    { id },
    { revision: period.revision },
    { revision: period.revision },
  )
  if (!('dryRun' in claimed) && !claimed.matched) throw new Refusal('assetConcurrent')
  // A no-op CAS waits for a concurrent owner; read its committed pointer afterwards.
  return (await ctx.db.select('account.AssetDepreciationPeriod', { id }))[0]!
}

export async function claimDepreciationAsset(ctx: Ctx, id: unknown): Promise<Row> {
  const asset = (await ctx.db.select('account.Asset', { id }))[0]
  if (!asset) throw new Refusal('assetMissing')
  const claimed = await ctx.db.compareAndSet(
    'account.Asset',
    { id },
    { revision: asset.revision },
    { revision: asset.revision },
  )
  if (!('dryRun' in claimed) && !claimed.matched) throw new Refusal('assetConcurrent')
  return (await ctx.db.select('account.Asset', { id }))[0]!
}

/** Group each account/side using exact company minor units, never floating point. */
export async function depreciationLines(ctx: Ctx, schedules: Row[], moveId: string): Promise<Row[]> {
  const { scale } = await ledgerOf(ctx)
  const groups = new Map<string, { accountId: unknown; side: 'debit' | 'credit'; amount: bigint }>()
  const journals = new Set<unknown>()
  for (const line of schedules) {
    const asset = (await ctx.db.select('account.Asset', { id: line.assetId }))[0]
    const category = asset && (await ctx.db.select('account.AssetCategory', { id: asset.categoryId }))[0]
    if (!asset || !category) throw new Refusal('assetMissing')
    journals.add(category.journalId)
    for (const [side, accountId] of [
      ['debit', category.expenseAccountId],
      ['credit', category.accumulatedAccountId],
    ] as const) {
      const key = `${side}:${String(accountId)}`
      const group = groups.get(key) ?? { accountId, side, amount: 0n }
      group.amount += moneyMinor(line.amount, scale)
      groups.set(key, group)
    }
  }
  if (journals.size !== 1) throw new Refusal('assetPeriodJournal')
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, group], index) => ({
      id: `${moveId}:${key}`,
      moveId,
      accountId: group.accountId,
      name: `KH/${assetMonth(schedules[0]!.accountingDate)}`,
      debit: minorText(group.side === 'debit' ? group.amount : 0n, scale),
      credit: minorText(group.side === 'credit' ? group.amount : 0n, scale),
      balance: minorText(group.side === 'debit' ? group.amount : -group.amount, scale),
      amountResidual: '0',
      reconciled: false,
      quantity: '1',
      priceUnit: '0',
      discount: '0',
      sequence: (index + 1) * 10,
    }))
}

/** Called before claiming the move so every writer takes month -> move/asset locks. */
export async function claimDepreciationMove(ctx: Ctx, move: Row): Promise<Row | null> {
  const source =
    move.sourceModule === ASSET_DEPRECIATION_SOURCE
      ? move
      : move.reversalOfId
        ? (await ctx.db.select('account.Move', { id: move.reversalOfId }))[0]
        : null
  if (source?.sourceModule !== ASSET_DEPRECIATION_SOURCE) return null
  const period = await claimAssetPeriod(ctx, assetMonth(source.accountingDate))
  if (period.moveId !== source.id) throw new Refusal('assetPeriodChanged')
  return source
}

/** Runs inside the ledger posting transaction, including when postMove is called directly. */
export async function settleDepreciationMove(ctx: Ctx, move: Row, source: Row): Promise<void> {
  const reversing = move.id !== source.id
  const month = assetMonth(source.accountingDate)
  const all = await ctx.db.select('account.AssetScheduleLine', { companyId: ctx.scope.company })
  const linked = all.filter((line) => line.moveId === source.id)
  if (!linked.length || linked.some((line) => line.state !== (reversing ? 'posted' : 'draft')))
    throw new Refusal('assetPeriodChanged')
  const assets = new Map<string, Row>()
  for (const id of [...new Set(linked.map((line) => String(line.assetId)))].sort())
    assets.set(id, await claimDepreciationAsset(ctx, id))
  if (
    linked.some((line) => {
      const asset = assets.get(String(line.assetId))!
      return (
        line.scheduleVersion !== asset.scheduleVersion ||
        (reversing ? !['running', 'paused'].includes(String(asset.state)) : asset.state !== 'running')
      )
    })
  )
    throw new Refusal('assetPeriodChanged')

  if (reversing) {
    if (all.some((line) => line.state === 'posted' && assetMonth(line.accountingDate) > month))
      throw new Refusal('assetPeriodReverseOrder')
  } else {
    const running = new Set(
      (await ctx.db.select('account.Asset', { state: 'running', companyId: ctx.scope.company })).map(
        (a) => a.id,
      ),
    )
    if (
      all.some(
        (line) =>
          running.has(line.assetId) &&
          ['planned', 'draft'].includes(String(line.state)) &&
          assetMonth(line.accountingDate) < month,
      )
    )
      throw new Refusal('assetPeriodOrder')
    if (
      all.some(
        (line) =>
          running.has(line.assetId) &&
          assetMonth(line.accountingDate) === month &&
          ['planned', 'draft'].includes(String(line.state)) &&
          line.moveId !== source.id,
      )
    )
      throw new Refusal('assetPeriodChanged')
    const category = (
      await ctx.db.select('account.AssetCategory', { id: assets.get(String(linked[0]!.assetId))!.categoryId })
    )[0]
    if (category?.journalId !== source.journalId || String(source.accountingDate) !== assetMonthEnd(month))
      throw new Refusal('assetPeriodChanged')
    const expected = await depreciationLines(ctx, linked, String(source.id))
    const actual = await ctx.db.select('account.MoveLine', { moveId: source.id })
    const { scale } = await ledgerOf(ctx)
    if (
      actual.length !== expected.length ||
      expected.some(
        (wanted) =>
          !actual.some(
            (held) =>
              held.accountId === wanted.accountId &&
              moneyMinor(held.debit, scale) === moneyMinor(wanted.debit, scale) &&
              moneyMinor(held.credit, scale) === moneyMinor(wanted.credit, scale),
          ),
      )
    )
      throw new Refusal('assetPeriodChanged')
  }
  const { scale } = await ledgerOf(ctx)
  for (const [id, asset] of assets) {
    const amount = linked
      .filter((line) => line.assetId === id)
      .reduce((sum, line) => sum + moneyMinor(line.amount, scale), 0n)
    const accumulated = moneyMinor(asset.accumulatedAmount, scale) + (reversing ? -amount : amount)
    if (
      accumulated < 0n ||
      accumulated > moneyMinor(asset.originalCost, scale) - moneyMinor(asset.residualValue, scale)
    )
      throw new Refusal('assetBasisInvalid')
    const values = {
      accumulatedAmount: minorText(accumulated, scale),
      carryingValue: minorText(moneyMinor(asset.originalCost, scale) - accumulated, scale),
      revision: Number(asset.revision ?? 0) + 1,
    }
    await ctx.db.update('account.Asset', { id }, values)
    await ctx.db.insertIfAbsent('account.AssetEvent', {
      id: `${String(move.id)}:${id}:${reversing ? 'reversed' : 'posted'}`,
      assetId: id,
      action: reversing ? 'schedule_reversed' : 'schedule_posted',
      before: { accumulatedAmount: asset.accumulatedAmount, carryingValue: asset.carryingValue },
      after: values,
      reason: null,
      actorId: ctx.actor ?? null,
      relatedId: move.id,
      createdAt: new Date().toISOString(),
    })
  }
  for (const line of linked)
    await ctx.db.update(
      'account.AssetScheduleLine',
      { id: line.id },
      reversing ? { state: 'planned', moveId: null } : { state: 'posted' },
    )
  if (reversing) {
    const period = (
      await ctx.db.select('account.AssetDepreciationPeriod', { id: assetPeriodId(ctx, month) })
    )[0]!
    await ctx.db.update(
      'account.AssetDepreciationPeriod',
      { id: period.id },
      {
        moveId: null,
        generation: Number(period.generation) + 1,
        revision: Number(period.revision) + 1,
      },
    )
  }
}
