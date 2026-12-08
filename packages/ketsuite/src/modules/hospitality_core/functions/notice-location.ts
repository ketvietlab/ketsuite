import { and, asc, eq, from, ilike, inArray, likeLiteral, or } from '@ketvietlab/ketjs'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { propertyReadScope } from './property-read-scope.ts'

/** Only page-admitted stays/rooms supply display facts; legacy cross-property refs stay closed. */
export async function noticeLocations(ctx: Ctx, rows: Row[]) {
  const S = ctx.table('hospitality_core.Stay'),
    R = ctx.table('hospitality_core.Room')
  const ids = [...new Set(rows.map((row) => row.stayId).filter(Boolean))]
  const stays = ids.length
    ? await ctx.db.all(
        from(S)
          .select(S.id, S.propertyId, S.code, S.currentRoomId)
          .where(eq(S.companyId!, ctx.scope.company), inArray(S.id, ids))
          .limit(100),
      )
    : []
  const byStay = new Map(stays.map((stay) => [stay.id, stay]))
  const roomIds = [...new Set(stays.map((stay) => stay.currentRoomId).filter(Boolean))]
  const rooms = roomIds.length
    ? await ctx.db.all(
        from(R)
          .select(R.id, R.propertyId, R.code)
          .where(eq(R.companyId!, ctx.scope.company), inArray(R.id, roomIds))
          .limit(100),
      )
    : []
  const byRoom = new Map(rooms.map((room) => [room.id, room]))
  return rows.map((row) => {
    const candidate = byStay.get(row.stayId),
      stay = candidate?.propertyId === row.propertyId ? candidate : null
    const candidateRoom = stay ? byRoom.get(stay.currentRoomId) : null,
      room = candidateRoom?.propertyId === row.propertyId ? candidateRoom : null
    return {
      ...row,
      stay: stay ? { id: stay.id, code: stay.code } : null,
      room: room ? { id: room.id, code: room.code } : null,
    }
  })
}

/** Search the visible stay/room references without leaking names from a different property. */
export async function noticeSearchCondition(ctx: Ctx, search: string, propertyId: string | null) {
  const N = ctx.table('hospitality_core.StayNotice'),
    S = ctx.table('hospitality_core.Stay'),
    R = ctx.table('hospitality_core.Room')
  const pattern = `%${likeLiteral(search)}%`,
    limit = 1000
  const rooms = await ctx.db.all(
    from(R)
      .select(R.id, R.propertyId)
      .where(
        eq(R.companyId!, ctx.scope.company),
        await propertyReadScope(ctx, R.propertyId, propertyId),
        ilike(R.code, pattern, true),
      )
      .orderBy(asc(R.id))
      .limit(limit + 1),
  )
  const byRoom = new Map(rooms.slice(0, limit).map((room) => [room.id, room.propertyId]))
  const stays = await ctx.db.all(
    from(S)
      .select(S.id, S.propertyId, S.code, S.currentRoomId)
      .where(
        eq(S.companyId!, ctx.scope.company),
        await propertyReadScope(ctx, S.propertyId, propertyId),
        or(ilike(S.code, pattern, true), inArray(S.currentRoomId, [...byRoom.keys()])),
      )
      .orderBy(asc(S.id))
      .limit(limit + 1),
  )
  const grouped = new Map<string, string[]>()
  for (const stay of stays.slice(0, limit))
    if (
      String(stay.code ?? '')
        .toLowerCase()
        .includes(search.toLowerCase()) ||
      byRoom.get(stay.currentRoomId) === stay.propertyId
    ) {
      const ids = grouped.get(String(stay.propertyId)) ?? []
      ids.push(String(stay.id))
      grouped.set(String(stay.propertyId), ids)
    }
  return {
    condition: or(
      ilike(N.guestName, pattern, true),
      ilike(N.receiptRef!, pattern, true),
      ...Array.from(grouped, ([propertyId, ids]) =>
        and(eq(N.propertyId, propertyId), inArray(N.stayId, ids)),
      ),
    ),
    partial: rooms.length > limit || stays.length > limit,
  }
}
