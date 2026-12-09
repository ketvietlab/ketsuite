import { asc, defineFn, eq, from, gt, inArray, isNull, or } from '@ketvietlab/ketjs'
import type { Row } from '@ketvietlab/ketjs'
import { hasPropertyScope, readRecord } from './command.ts'

const LIMIT = 20
export type RoomGuestAllocation = {
  kind: 'occupied' | 'arrival'
  stayId: string
  reservationId: string | null
  code: string
  guestName: string | null
  checkIn: string
  checkOut: string
  expectedArrivalTime: string | null
}

/** Guest facts are deliberately separate from the PII-free housekeeping board grant. */
export const roomGuestContextFunctions = {
  getRoomGuestContext: defineFn({
    input: { id: 'id' },
    output: { room: 'json?', allocations: 'json', partial: 'bool' },
    effects: [
      'read:hospitality_core.Room',
      'read:hospitality_core.Property',
      'read:hospitality_core.Stay',
      'read:hospitality_core.Reservation',
      'read:hospitality_core.RoomAssignment',
      'read:partner.Partner',
    ],
    handler: async (ctx, args) => {
      const room = await readRecord(ctx, 'hospitality_core.Room', args.id)
      const property = room ? await readRecord(ctx, 'hospitality_core.Property', room.propertyId) : null
      if (!room || !property || !hasPropertyScope(ctx, property))
        return { room: null, allocations: [], partial: false }
      const S = ctx.table('hospitality_core.Stay'),
        A = ctx.table('hospitality_core.RoomAssignment'),
        B = ctx.table('hospitality_core.Reservation'),
        P = ctx.table('partner.Partner')
      const fields = [S.id, S.code, S.partnerId, S.reservationId!, S.checkIn, S.checkOut, S.state]
      const [occupied, held] = await Promise.all([
        ctx.db.all(
          from(S)
            .select(...fields)
            .where(
              eq(S.companyId!, ctx.scope.company),
              eq(S.propertyId, property.id),
              eq(S.currentRoomId!, room.id),
              eq(S.state, 'checked_in'),
            )
            .orderBy(asc(S.checkOut), asc(S.id))
            .limit(LIMIT + 1),
        ),
        ctx.db.all(
          from(A)
            .select(A.id, A.stayId, A.startAt)
            .where(
              eq(A.companyId!, ctx.scope.company),
              eq(A.propertyId, property.id),
              eq(A.roomId, room.id),
              eq(A.state, 'held'),
              or(isNull(A.endAt!), gt(A.endAt!, new Date().toISOString())),
            )
            .orderBy(asc(A.startAt), asc(A.id))
            .limit(LIMIT + 1),
        ),
      ])
      const ids = [...new Set(held.slice(0, LIMIT).map((item) => item.stayId))]
      const arriving = ids.length
        ? await ctx.db.all(
            from(S)
              .select(...fields)
              .where(
                eq(S.companyId!, ctx.scope.company),
                eq(S.propertyId, property.id),
                eq(S.state, 'draft'),
                inArray(S.id, ids),
              )
              .orderBy(asc(S.checkIn), asc(S.id))
              .limit(LIMIT),
          )
        : []
      const stays = [...occupied.slice(0, LIMIT), ...arriving]
      const bookingIds = [...new Set(stays.map((item) => item.reservationId).filter(Boolean))]
      const bookings = bookingIds.length
        ? await ctx.db.all(
            from(B)
              .select(B.id, B.stayId!, B.code, B.state, B.expectedArrivalTime!)
              .where(
                eq(B.companyId!, ctx.scope.company),
                eq(B.propertyId, property.id),
                inArray(B.id, bookingIds),
                inArray(B.state, ['confirmed', 'checked_in']),
              )
              .limit(LIMIT * 2),
          )
        : []
      const canonical = (stay: Row) =>
        bookings.find((booking) => booking.id === stay.reservationId && booking.stayId === stay.id)
      const admitted = stays.filter((stay) =>
        stay.state === 'checked_in' ? true : canonical(stay)?.state === 'confirmed',
      )
      const partnerIds = [...new Set(admitted.map((stay) => stay.partnerId))]
      const people = partnerIds.length
        ? await ctx.db.all(
            from(P)
              .select(P.id, P.name)
              .where(inArray(P.id, partnerIds))
              .limit(LIMIT * 2),
          )
        : []
      return {
        room: { id: room.id, code: room.code, propertyId: property.id },
        partial: occupied.length > LIMIT || held.length > LIMIT,
        allocations: admitted.map((stay): RoomGuestAllocation => {
          const booking = canonical(stay)
          return {
            kind: stay.state === 'checked_in' ? 'occupied' : 'arrival',
            stayId: String(stay.id),
            reservationId: booking ? String(booking.id) : null,
            code: String(booking?.code ?? stay.code),
            guestName: (people.find((person) => person.id === stay.partnerId)?.name as string) ?? null,
            checkIn: String(stay.checkIn),
            checkOut: String(stay.checkOut),
            expectedArrivalTime: (booking?.expectedArrivalTime as string) ?? null,
          }
        }),
      }
    },
  }),
}
