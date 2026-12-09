import { eq, from, inArray } from '@ketvietlab/ketjs'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { readByIds } from './stay-book.ts'

export const serviceSummaryReads = [
  'Reservation',
  'Stay',
  'Folio',
  'Room',
  'Charge',
  'partner.Partner',
  'uom.Unit',
] as const

/** Enrich only the visible page. Charge counts are aggregated in the database, not loaded as a ledger. */
export async function serviceSummaries(ctx: Ctx, rows: Row[]): Promise<Row[]> {
  if (!rows.length) return rows
  const reservations = await readByIds(
    ctx,
    'hospitality_core.Reservation',
    rows.map((row) => row.reservationId),
    ['id', 'code', 'propertyId', 'partnerId', 'stayId'],
  )
  const stays = await readByIds(
    ctx,
    'hospitality_core.Stay',
    rows.flatMap((row) => [row.stayId, reservations.get(row.reservationId)?.stayId]),
    ['id', 'code', 'propertyId', 'partnerId', 'currentRoomId'],
  )
  const folios = await readByIds(
    ctx,
    'hospitality_core.Folio',
    rows.map((row) => row.folioId),
    ['id', 'code', 'propertyId', 'state'],
  )
  const guests = await readByIds(
    ctx,
    'partner.Partner',
    [...reservations.values(), ...stays.values()].map((row) => row.partnerId),
    ['id', 'name'],
  )
  const rooms = await readByIds(
    ctx,
    'hospitality_core.Room',
    [...stays.values()].map((row) => row.currentRoomId),
    ['id', 'code', 'propertyId'],
  )
  const units = await readByIds(
    ctx,
    'uom.Unit',
    rows.map((row) => row.uomId),
    ['id', 'name'],
  )
  const C = ctx.table('hospitality_core.Charge')
  const groups = await ctx.db.group(
    from(C)
      .where(
        eq(C.companyId!, ctx.scope.company),
        inArray(
          C.extraLineId!,
          rows.map((row) => row.id),
        ),
      )
      .groupBy({ col: C.extraLineId! }, { col: C.folioId }, { col: C.state })
      .aggregate({ fn: 'count', as: 'charges' }),
  )
  const counts = new Map<string, { active: number; voided: number; total: number }>()
  for (const group of groups) {
    const key = JSON.stringify(group.key.slice(0, 2))
    const value = counts.get(key) ?? { active: 0, voided: 0, total: 0 }
    const count = Number(group.aggregates.charges)
    value.total += count
    if (group.key[2] === 'active') value.active += count
    if (group.key[2] === 'void') value.voided += count
    counts.set(key, value)
  }
  return rows.map((row) => {
    const scoped = (related: Row | undefined) =>
      related?.propertyId === row.propertyId ? related : undefined
    const reservation = scoped(reservations.get(row.reservationId))
    const stay = scoped(stays.get(row.stayId ?? reservation?.stayId))
    const room = scoped(rooms.get(stay?.currentRoomId))
    const folio = scoped(folios.get(row.folioId))
    const posted = counts.get(JSON.stringify([row.id, row.folioId])) ?? { active: 0, voided: 0, total: 0 }
    return {
      ...row,
      targetCode: (row.stayId ? stay?.code : reservation?.code) ?? '',
      guestName: guests.get(stay?.partnerId ?? reservation?.partnerId)?.name ?? '',
      roomCode: room?.code ?? '',
      unitName: units.get(row.uomId)?.name ?? '',
      chargeState: posted.active ? 'posted' : posted.voided ? 'voided' : 'unposted',
      resultState: posted.active
        ? 'charged'
        : posted.voided
          ? 'voided'
          : !row.active
            ? 'inactive'
            : 'unposted',
      chargeCount: posted.active,
      voidedChargeCount: posted.voided,
      next: folio ? 'folio' : '',
      folioCode: folio?.code ?? '',
      folioHref: folio ? `/admin/hospitality/folios/${encodeURIComponent(String(folio.id))}` : '',
      nextHref: folio ? `/admin/hospitality/folios/${encodeURIComponent(String(folio.id))}` : '',
      locked: folio?.state !== 'open' || posted.total > 0,
    }
  })
}
