import type { Row } from '@ketvietlab/ketjs'

/** Preserve millisecond boundaries when an adapter returns native Date values. */
export const temporaryRoleTime = (value: unknown): number =>
  value instanceof Date ? value.getTime() : Date.parse(String(value ?? ''))

/** Request time, not a worker or a cached projection, is the authority for a lease. */
export const temporaryRoleApplies = (row: Row, now = Date.now()): boolean => {
  const from = temporaryRoleTime(row.validFrom)
  const until = temporaryRoleTime(row.validUntil)
  return (
    row.state === 'active' &&
    Number.isFinite(from) &&
    Number.isFinite(until) &&
    from < until &&
    from <= now &&
    now < until
  )
}

export const temporaryRoleState = (row: Row, now = Date.now()): string => {
  if (row.state === 'revoked' || row.state === 'expired') return String(row.state)
  const from = temporaryRoleTime(row.validFrom)
  const until = temporaryRoleTime(row.validUntil)
  if (row.state !== 'active' || !Number.isFinite(from) || !Number.isFinite(until) || from >= until)
    return 'invalid'
  if (until <= now) return 'expired'
  if (from > now) return 'scheduled'
  return until - now <= 30 * 60_000 ? 'expiring' : 'active'
}
