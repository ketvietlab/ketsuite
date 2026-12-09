import type { Ctx, Row } from '@ketvietlab/ketjs'
import { compareDecimals } from '../../account/money.ts'
import { readRecord } from './command.ts'

const fields = [
  'amount',
  'rateType',
  'mealPlan',
  'minStay',
  'maxStay',
  'minAdvanceDays',
  'cancellationPolicyId',
  'isDefault',
  'active',
] as const

type Value = string | boolean | null
const value = (raw: unknown): Value => (raw == null ? null : typeof raw === 'boolean' ? raw : String(raw))

export function rateChangesForRead(raw: unknown) {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  return raw.slice(0, 64).flatMap((entry) => {
    if (
      !entry ||
      typeof entry !== 'object' ||
      typeof entry.field !== 'string' ||
      !fields.includes(entry.field as (typeof fields)[number]) ||
      seen.has(entry.field)
    )
      return []
    const primitive = (v: unknown) =>
      v == null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'
    if (!primitive(entry.before) || !primitive(entry.after)) return []
    seen.add(entry.field)
    return [
      {
        field: entry.field,
        before: value(entry.before),
        after: value(entry.after),
        ...(entry.field === 'cancellationPolicyId'
          ? {
              beforeLabel: typeof entry.beforeLabel === 'string' ? entry.beforeLabel : null,
              afterLabel: typeof entry.afterLabel === 'string' ? entry.afterLabel : null,
            }
          : {}),
      },
    ]
  })
}

/** Closed list of catalogue conditions: no guest/profile fields, notes or credentials. */
export async function rateChangeDetails(ctx: Ctx, before: Row | null, after: Row | null) {
  if (!before || !after) return { created: !before, changes: [] }
  const changes: Array<{
    field: string
    before: Value
    after: Value
    beforeLabel?: string | null
    afterLabel?: string | null
  }> = []
  for (const field of fields) {
    const previous = value(before[field]),
      next = value(after[field])
    const decimal = (raw: Value) => typeof raw === 'string' && /^-?\d+(?:\.\d+)?$/.test(raw)
    const same =
      field === 'amount' && decimal(previous) && decimal(next)
        ? compareDecimals(String(previous), String(next)) === 0
        : previous === next
    if (same) continue
    const change: (typeof changes)[number] = { field, before: previous, after: next }
    if (field === 'cancellationPolicyId') {
      const previousPolicy = previous
        ? await readRecord(ctx, 'hospitality_core.CancellationPolicy', previous)
        : null
      const nextPolicy = next ? await readRecord(ctx, 'hospitality_core.CancellationPolicy', next) : null
      change.beforeLabel = previousPolicy ? String(previousPolicy.name) : null
      change.afterLabel = nextPolicy ? String(nextPolicy.name) : null
    }
    changes.push(change)
  }
  return { created: false, changes }
}
