import { randomUUID } from 'node:crypto'
import { desc, eq, from, inArray } from '@ketvietlab/ketjs'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { compareDecimals } from '../../account/money.ts'

const fields = [
  'code',
  'name',
  'type',
  'feeRule',
  'description',
  'freeCancellationHours',
  'penaltyPercent',
  'active',
] as const

/** A bounded closed projection; no copied terms, guest data or arbitrary event payloads. */
export function policyChangedFields(raw: unknown): string[] {
  return Array.isArray(raw)
    ? [
        ...new Set(
          raw
            .slice(0, 32)
            .filter(
              (field) => typeof field === 'string' && fields.includes(field as (typeof fields)[number]),
            ),
        ),
      ]
    : []
}

export async function recordPolicyChange(ctx: Ctx, before: Row | null, after: Row) {
  const changedFields = before
    ? fields.filter((field) => {
        if (field === 'penaltyPercent')
          return compareDecimals(String(before[field] ?? '0'), String(after[field] ?? '0')) !== 0
        return String(before[field] ?? '') !== String(after[field] ?? '')
      })
    : []
  await ctx.db.insert('hospitality_core.PolicyChange', {
    id: randomUUID(),
    policyId: after.id,
    actorId: ctx.actor,
    created: !before,
    active: after.active === true,
    changedFields,
    occurredAt: new Date().toISOString(),
  })
}

export async function policyHistory(ctx: Ctx, policyId: unknown) {
  const H = ctx.table('hospitality_core.PolicyChange')
  const history = await ctx.db.all(
    from(H)
      .where(eq(H.companyId!, ctx.scope.company), eq(H.policyId, policyId))
      .orderBy(desc(H.occurredAt), desc(H.id))
      .limit(20),
  )
  const ids = [...new Set(history.map((entry) => entry.actorId).filter(Boolean))]
  const names = new Map<unknown, unknown>()
  if (ids.length && ctx.manifest.models['user.User']) {
    const U = ctx.table('user.User')
    for (const user of await ctx.db.all(from(U).select(U.id, U.name).where(inArray(U.id, ids)).limit(20)))
      names.set(user.id, user.name)
  }
  return history.map((entry) => ({
    id: entry.id,
    occurredAt: entry.occurredAt,
    actorId: entry.actorId,
    actorName: names.get(entry.actorId) ?? null,
    created: entry.created === true,
    active: typeof entry.active === 'boolean' ? entry.active : null,
    changedFields: policyChangedFields(entry.changedFields),
  }))
}
