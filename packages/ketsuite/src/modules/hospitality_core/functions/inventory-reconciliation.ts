import { eq, from, gte, inArray, isNull, lt, lte, not, or } from '@ketvietlab/ketjs'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { addCalendarDays, zonedMidnight } from '../calendar.ts'

export type InventoryComparison = {
  expectedSold: number
  drift: number | null
  reconciliation: 'matched' | 'drift' | 'retry'
}

/** Seven aggregate reads, independent of reservation volume; no guest data leaves the database. */
export async function compareInventory(
  ctx: Ctx,
  property: Row,
  roomTypeIds: unknown[],
  days: string[],
  before: Row[],
): Promise<Map<string, InventoryComparison>> {
  const result = new Map<string, InventoryComparison>()
  if (!roomTypeIds.length) return result
  const R = ctx.table('hospitality_core.Reservation')
  const expected = new Map<string, number>()
  for (const day of days) {
    const midnight = zonedMidnight(addCalendarDays(day, 1), String(property.timezone)).toISOString()
    const groups = await ctx.db.group(
      from(R)
        .where(
          eq(R.companyId!, ctx.scope.company),
          eq(R.propertyId, property.id),
          inArray(R.roomTypeId, roomTypeIds),
          inArray(R.state, ['confirmed', 'checked_in']),
          or(isNull(R.bookingType!), not(eq(R.bookingType!, 'hourly'))),
          lt(R.checkIn, midnight),
          gte(R.checkOut, midnight),
        )
        .groupBy({ col: R.roomTypeId })
        .aggregate(
          { fn: 'sum', col: R.roomQuantity!, as: 'quantity' },
          { fn: 'count', as: 'reservations' },
          { fn: 'count', col: R.roomQuantity!, as: 'quantified' },
        ),
    )
    for (const group of groups)
      expected.set(
        `${group.key[0]}:${day}`,
        Number(group.aggregates.quantity ?? 0) +
          Number(group.aggregates.reservations) -
          Number(group.aggregates.quantified),
      )
  }
  // PostgreSQL's default read-committed transaction can see a concurrent writer
  // between statements. Never publish that moving snapshot as confirmed drift.
  const L = ctx.table('hospitality_core.AvailabilityLedger')
  const after = await ctx.db.all(
    from(L)
      .where(
        eq(L.companyId!, ctx.scope.company),
        eq(L.propertyId, property.id),
        inArray(L.roomTypeId, roomTypeIds),
        gte(L.date, days[0]),
        lte(L.date, days.at(-1)),
      )
      .limit(175),
  )
  const previous = new Map(before.map((row) => [`${row.roomTypeId}:${row.date}`, row]))
  const current = new Map(after.map((row) => [`${row.roomTypeId}:${row.date}`, row]))
  const token = (row: Row | undefined) =>
    JSON.stringify(row && [row.version, row.sold, row.total, row.blocked])
  for (const id of roomTypeIds)
    for (const day of days) {
      const key = `${id}:${day}`
      const expectedSold = expected.get(key) ?? 0
      const stable = token(previous.get(key)) === token(current.get(key))
      const drift = stable ? Number(current.get(key)?.sold ?? 0) - expectedSold : null
      result.set(key, {
        expectedSold,
        drift,
        reconciliation: !stable ? 'retry' : drift ? 'drift' : 'matched',
      })
    }
  return result
}
