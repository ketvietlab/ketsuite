import { defineFn } from '@ketvietlab/ketjs'
import type { Ctx } from '@ketvietlab/ketjs'
import { subtractDecimals } from '../../account/money.ts'
import { occupancyDates } from '../inventory.ts'
import { planReservation, planStayDeparture, reservationQuoteEffects } from '../operations.ts'
import { commandIssue, hasPropertyScope, readRecord } from './command.ts'

/** A read-only quote. The writer still checks the version, price and inventory atomically. */
export async function previewReservationAmendmentHandler(ctx: Ctx, args: Record<string, unknown>) {
  const fail = (field: string, code: string) => ({ ok: false, errors: [commandIssue(field, code)] })
  const reservation = await readRecord(ctx, 'hospitality_core.Reservation', args.id)
  if (!reservation) return fail('id', 'reservation_missing')
  const property = await readRecord(ctx, 'hospitality_core.Property', reservation.propertyId)
  if (!property || !hasPropertyScope(ctx, property)) return fail('id', 'reservation_missing')
  if (reservation.provider !== 'direct') return fail('provider', 'reservation_external_readonly')
  const stay = await readRecord(ctx, 'hospitality_core.Stay', reservation.stayId)
  if (reservation.state !== 'confirmed' || stay?.state !== 'draft')
    return fail('state', 'reservation_cannot_amend')
  if (Number(reservation.version) !== Number(args.expectedVersion))
    return fail('expectedVersion', 'transition_conflict')
  if (!String(args.reason ?? '').trim() || String(args.reason).trim().length > 500)
    return fail('reason', 'amendment_reason')
  const guest = await readRecord(ctx, 'partner.Partner', args.partnerId)
  if (!guest) return fail('partnerId', 'partner_missing')
  const plan = await planReservation(ctx, {
    ...args,
    propertyId: reservation.propertyId,
    bookingType: reservation.bookingType,
    billingMode: reservation.billingMode,
    provider: reservation.provider,
    excludeReservationId: reservation.id,
  })
  // The quote sees the current booking's own reserved nights as occupied. They are
  // released and reacquired by replaceReservedInventory when the writer commits.
  const previousDates = new Set(
    reservation.bookingType === 'hourly'
      ? []
      : occupancyDates(reservation.checkIn, reservation.checkOut, String(property.timezone)),
  )
  const errors = plan.errors.filter(
    (error) =>
      error.code !== 'no_availability' ||
      reservation.roomTypeId !== args.roomTypeId ||
      !previousDates.has(String(error.params?.date)) ||
      Number(error.params?.available) + Number(reservation.roomQuantity ?? 1) <
        Number(error.params?.required),
  )
  if (errors.length || !plan.schedule) return { ok: false, errors }
  return {
    ok: true,
    review: {
      expectedVersion: reservation.version,
      amountTotal: plan.schedule.amountTotal,
      previousAmount: reservation.amountTotal,
      difference: subtractDecimals(plan.schedule.amountTotal, String(reservation.amountTotal)),
      guest: guest.name,
      roomType: plan.roomType?.name,
      checkIn: plan.schedule.checkIn,
      checkOut: plan.schedule.checkOut,
      releasesRoom:
        reservation.roomTypeId !== args.roomTypeId ||
        reservation.checkIn !== plan.schedule.checkIn ||
        reservation.checkOut !== plan.schedule.checkOut,
    },
  }
}

export async function previewStayDepartureHandler(ctx: Ctx, args: Record<string, unknown>) {
  const fail = (field: string, code: string) => ({ ok: false, errors: [commandIssue(field, code)] })
  if (!String(args.reason ?? '').trim() || String(args.reason).trim().length > 500)
    return fail('reason', 'amendment_reason')
  const plan = await planStayDeparture(ctx, args)
  if (plan.errors.length || !plan.schedule) return { ok: false, errors: plan.errors }
  if (Number(plan.stay!.version) !== Number(args.expectedVersion))
    return fail('expectedVersion', 'transition_conflict')
  const reservation = plan.reservation!
  return {
    ok: true,
    review: {
      ...plan.finance,
      expectedVersion: plan.stay!.version,
      amountTotal: plan.schedule.amountTotal,
      previousAmount: reservation.amountTotal,
      difference: subtractDecimals(plan.schedule.amountTotal, String(reservation.amountTotal)),
      checkIn: plan.schedule.checkIn,
      checkOut: plan.schedule.checkOut,
    },
  }
}

export const reservationAmendmentFunctions = {
  previewStayDeparture: defineFn({
    input: { stayId: 'id', expectedVersion: 'int', checkOut: 'datetime', reason: 'text' },
    output: { ok: 'bool', review: 'json?', errors: 'json?' },
    effects: [
      'read:hospitality_core.Stay',
      'read:hospitality_core.Reservation',
      'read:hospitality_core.Property',
      'read:hospitality_core.Room',
      'read:hospitality_core.RoomAssignment',
      'read:hospitality_core.RoomBlock',
      'read:hospitality_core.Folio',
      'read:hospitality_core.Charge',
      'read:hospitality_core.RoomNightSnapshot',
      'read:hospitality_core.AvailabilityLedger',
    ],
    handler: previewStayDepartureHandler,
  }),
  previewReservationAmendment: defineFn({
    input: {
      id: 'id',
      expectedVersion: 'int',
      partnerId: 'id',
      roomTypeId: 'id',
      checkIn: 'datetime',
      checkOut: 'datetime',
      adults: 'int',
      children: 'int',
      rate: 'decimal',
      reason: 'text',
    },
    output: { ok: 'bool', review: 'json?', errors: 'json?' },
    effects: [...reservationQuoteEffects, 'read:partner.Partner', 'read:hospitality_core.Stay'],
    handler: previewReservationAmendmentHandler,
  }),
}
