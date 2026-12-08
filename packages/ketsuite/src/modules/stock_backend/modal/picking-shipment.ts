import type { Route, Row, ServeContext } from '@ketvietlab/ketjs'
import { optionalRead } from '../../backend/optional-read.ts'
import { recipientDivisions } from '../../stock/recipient.ts'
import { SHIPMENT_TONES, shipmentHref } from '../delivery/shared.ts'

const OPEN = ['waiting', 'confirmed', 'assigned']

/** A carrier a delivery's new parcel may go with, at its rates (`stock.getShipmentDraft`). */
export type DraftCarrier = {
  id: string
  code: string
  name: string
  baseFee: string
  extraKgFee: string
  codFeeRate: string
  codModes: string[]
  /** How the parcel's cash is collected if it goes with this carrier. */
  codMode: string
  isDefault: boolean
}
/** What a delivery's new parcel starts with, and the carriers it may go with. */
export type ShipmentDraft = {
  carrierId: string
  codMode: string
  recipientName: string | null
  recipientPhone: string | null
  recipientProvince: string | null
  recipientProvinceName: string | null
  recipientCommune: string | null
  recipientCommuneName: string | null
  recipientStreet: string | null
  weight: string
  cod: string
  codLimit: string
  currency: string | null
  scale: number
  carriers: DraftCarrier[]
}
/** A delivery's parcel as its page reads it on the rail. */
export type PickingParcel = {
  id: string
  name: string
  href: string
  state: string
  statusText: string
  tone: 'neutral' | 'info' | 'positive' | 'warning' | 'danger'
  revision: number
  carrierName: string | null
  trackingCode: string | null
  recipient: string
  address: string
  cod: string
  codMode: string | null
  fees: { shipping: string; cod: string; total: string } | null
  currency: string | null
}
/**
 * K48: a delivery's parcel and its next step from the delivery's page. `create`: the reader makes the parcel
 * here, from `draft`; `book`: a draft parcel is booked on its own page; `handOver`: the booked parcel is handed
 * to its carrier from here, which completes the delivery; `waitGoods`: booked, it waits for the delivery's goods
 * to be held whole.
 */
export type PickingShipment = {
  create: boolean
  draft: ShipmentDraft | null
  parcel: PickingParcel | null
  step: 'create' | 'book' | 'handOver' | 'waitGoods' | null
}

/** A parcel's address, street first, as its recipient reads it. */
const addressOf = async (row: Row) => {
  const province = row.recipientProvince
    ? (await recipientDivisions()).find((value) => value.id === row.recipientProvince)
    : undefined
  const commune = row.recipientProvince
    ? (await recipientDivisions(String(row.recipientProvince), '', 1000)).find(
        (value) => value.id === row.recipientCommune,
      )
    : undefined
  return [row.recipientStreet, commune?.name, province?.name].filter(Boolean).join(', ')
}

/**
 * K48: a delivery's page leads to its shipment, for a reader of shipments, or offers to make one while the
 * delivery to a customer still waits, for who may; and names the parcel's next step there.
 */
export async function pickingShipment(
  ctx: ServeContext,
  url: URL,
  req: Parameters<Route>[1],
  picking: Row,
  code: unknown,
  /** Whether it takes goods to a customer and returns none: what `stock.createShipment` accepts. */
  toCustomer: boolean,
): Promise<PickingShipment | null> {
  if (code !== 'outgoing') return null
  const _ = ctx.translate(ctx.localeOf(url, req) === 'en' ? 'en' : 'vi')
  const parcels =
    (await optionalRead<Row[]>(ctx, 'stock.listShipments', { pickingId: picking.id }, url, req, [])) ?? []
  // The live parcel first, else the latest one cancelled.
  const listed = parcels.find((row) => row.state !== 'cancel') ?? parcels.at(-1)
  const open = OPEN.includes(String(picking.state))
  const mayCreate =
    (!listed || listed.state === 'cancel') &&
    toCustomer &&
    open &&
    (await ctx.allows('stock.createShipment', url, req))
  // What the new parcel would start with; none when the company has no carrier to send it with.
  const draft = mayCreate
    ? await optionalRead<ShipmentDraft | null>(
        ctx,
        'stock.getShipmentDraft',
        { pickingId: picking.id },
        url,
        req,
        null,
      )
    : null
  const create = Boolean(draft?.carriers.length)
  if (!listed && !create) return null
  // The parcel's own read carries its fees, recipient and whether its goods are all held.
  const row = listed
    ? ((await optionalRead<Row | null>(ctx, 'stock.getShipment', { id: listed.id }, url, req, null)) ??
      listed)
    : null
  const parcel: PickingParcel | null = row
    ? {
        id: String(row.id),
        name: String(row.name),
        href: shipmentHref(url, row.id),
        state: String(row.state),
        statusText: _(`stock_backend.shipment.state.${String(row.state)}`),
        tone: SHIPMENT_TONES[String(row.state)] ?? 'neutral',
        revision: Number(row.revision ?? 0),
        carrierName: (row.carrierName as string | null | undefined) ?? null,
        trackingCode: (row.trackingCode as string | null | undefined) ?? null,
        recipient: [row.recipientName, row.recipientPhone].filter(Boolean).join(' · '),
        address: await addressOf(row),
        cod: String(row.cod ?? '0'),
        codMode: (row.codMode as string | null | undefined) ?? null,
        fees: (row.fees as PickingParcel['fees'] | undefined) ?? null,
        currency: (row.currency as string | null | undefined) ?? null,
      }
    : null
  const step = async (): Promise<PickingShipment['step']> => {
    if (!parcel || parcel.state === 'cancel') return create ? 'create' : null
    if (parcel.state === 'draft')
      return open && (await ctx.allows('stock.bookShipment', url, req)) ? 'book' : null
    if (parcel.state !== 'booked') return null
    // Handing over completes the delivery whole: it waits until every good is held, unless it is done.
    if (row?.ready !== true) return 'waitGoods'
    return (await ctx.allows('stock.handOverShipment', url, req)) ? 'handOver' : null
  }
  return { create, draft: create ? draft : null, parcel, step: await step() }
}
