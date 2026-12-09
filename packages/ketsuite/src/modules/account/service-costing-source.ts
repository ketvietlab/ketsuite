import { and, eq, from, inArray } from '@ketvietlab/ketjs'
import type { Ctx } from '@ketvietlab/ketjs'

/** Every entry point invoking source reversal must declare its claim and fence access. */
export const serviceCostReversalEffects = [
  'read:account.CostSourceClaim',
  'read:account.CostingFence',
  'write:account.CostingFence',
]

/** Model ids are tenant-wide even when reads are company-scoped. */
export async function claimServiceCostFence(ctx: Ctx): Promise<boolean> {
  if (!ctx.scope.company) throw new Error('costing requires an active company')
  const id = `service:${ctx.scope.company}`
  await ctx.db.insertIfAbsent('account.CostingFence', { id, revision: 0 })
  const fence = (await ctx.db.select('account.CostingFence', { id }))[0]
  if (!fence) return false
  const claimed = await ctx.db.compareAndSet(
    'account.CostingFence',
    { id },
    { revision: fence.revision },
    { revision: Number(fence.revision) + 1 },
  )
  return 'dryRun' in claimed || claimed.matched
}

/** Point lookups through the claim primary key, bounded for SQLite and PostgreSQL. */
export async function claimedServiceCostLines(ctx: Ctx, lineIds: string[]): Promise<Set<string>> {
  const C = ctx.table('account.CostSourceClaim'),
    claimed = new Set<string>()
  for (let at = 0; at < lineIds.length; at += 400) {
    const rows = await ctx.db.all(
      from(C).where(and(inArray(C.id, lineIds.slice(at, at + 400)), eq(C.active, true))),
    )
    for (const row of rows) claimed.add(String(row.lineId))
  }
  return claimed
}
