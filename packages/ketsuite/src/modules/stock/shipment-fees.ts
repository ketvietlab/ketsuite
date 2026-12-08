import type { Row } from '@ketvietlab/ketjs'
import { moneyMinor, share } from './exact.ts'

/**
 * What a carrier charges for a parcel (K46), exact in minor units. Pure: the delivery functions book with it,
 * and a delivery's page quotes with it while its shipment dialog is typed, so the quote is what booking fixes.
 */

/** A parcel's weight in hundredths of a kilogram, from its text ("1.25"). */
export const hundredths = (weight: unknown) => {
  const [whole, fraction = ''] = String(weight ?? '0').split('.')
  return BigInt(whole || '0') * 100n + BigInt((fraction + '00').slice(0, 2))
}

/** What a carrier charges to carry a parcel: its first kilogram, and each kilogram begun after it. */
export const carryingFee = (carrier: Row, weight: unknown, scale: number) => {
  const over = hundredths(weight) - 100n
  const extra = over > 0n ? (over + 99n) / 100n : 0n
  return moneyMinor(carrier.baseFee, scale) + extra * moneyMinor(carrier.extraKgFee, scale)
}

/** What a carrier charges to collect cash on delivery: its rate, a percentage, of the amount. */
export const collectionFee = (carrier: Row, cod: bigint) =>
  share(cod, moneyMinor(carrier.codFeeRate, 2), 10000n)

/** What the carrier itself collects of a parcel's COD: none when staff collect it, less a driver's advance. */
export const carrierCollects = (row: Row, scale: number) =>
  row.codMode === 'staff'
    ? 0n
    : moneyMinor(row.cod, scale) -
      (row.codMode === 'advance' ? moneyMinor(row.advanceAmount ?? row.cod, scale) : 0n)
