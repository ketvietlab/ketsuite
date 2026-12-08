import type { Ctx, Row } from '@ketvietlab/ketjs'
import { fefoTime } from './lot-policy.ts'
import { ours } from './scope.ts'
import { sourcesUnder, trackingOf } from './stock-ledger.ts'

/**
 * Why stock a move could not hold is missing (K58, #1725, D-4 = c). Reservation already refuses a
 * lot past its expiry or removal date; a channel that ships before the warehouse records it then
 * sees a shortfall with no reason. This reads, and never holds or issues, what such a shortfall
 * leaves on the shelf: per product, the stock under the move's source that sits only in lots past
 * their dates. Quarantined and archived lots are not counted: they are held back for another
 * reason, so a shortfall they would cover stays an ordinary one.
 */

export type ShortfallLine = { productId: string; locationId: string; quantity: number }

const n = (value: unknown) => Number(value ?? 0) || 0
const EPSILON = 0.000001

/** Whether the lot is out of date at `at`: past its expiry or its removal date, and nothing else. */
export const lotPastDates = (lot: Row | undefined, at: number): boolean =>
  !!lot &&
  lot.active !== false &&
  lot.quarantined !== true &&
  ['expirationDate', 'removalDate'].some(
    (field) => !!lot[field] && new Date(String(lot[field])).getTime() <= at,
  )

/**
 * For each line short of stock, how much free stock under its source sits in out-of-date lots, and
 * which lots. `expiredOnly` holds when every line is covered by such lots alone: the shortfall is
 * then the expired lots', not a lack of goods. A line of an untracked product, or one the expired
 * lots do not cover, makes it false.
 */
export async function expiredLotShortfall(
  ctx: Ctx,
  lines: ShortfallLine[],
  at = Date.now(),
): Promise<{ expiredOnly: boolean; lines: Row[] }> {
  const out: Row[] = []
  for (const line of lines.filter((entry) => entry.quantity > EPSILON)) {
    // A product this company cannot see has no lots of its own here: an ordinary shortage, not an error.
    const visible = (await ctx.db.select('product.Product', { id: line.productId })).length > 0
    const tracking = visible ? await trackingOf(ctx, line.productId) : 'none'
    const sources = new Set(await sourcesUnder(ctx, line.locationId))
    const lots = new Map(
      (await ours(ctx, 'stock.Lot', { productId: line.productId })).map((lot) => [String(lot.id), lot]),
    )
    const held = new Map<string, number>()
    if (tracking !== 'none')
      for (const quant of await ours(ctx, 'stock.Quant', { productId: line.productId })) {
        if (!sources.has(String(quant.locationId)) || quant.lotId == null) continue
        const lot = lots.get(String(quant.lotId))
        const free = n(quant.quantity) - n(quant.reservedQuantity)
        if (free <= EPSILON || !lotPastDates(lot, at)) continue
        held.set(String(quant.lotId), (held.get(String(quant.lotId)) ?? 0) + free)
      }
    const expired = [...held.values()].reduce((sum, quantity) => sum + quantity, 0)
    out.push({
      productId: line.productId,
      locationId: line.locationId,
      missing: String(line.quantity),
      expired: String(expired),
      covered: expired >= line.quantity - EPSILON,
      lots: [...held]
        .map(([lotId, quantity]) => ({ lot: lots.get(lotId)!, quantity }))
        .sort(
          (a, b) => fefoTime(a.lot) - fefoTime(b.lot) || String(a.lot.name).localeCompare(String(b.lot.name)),
        )
        .map(({ lot, quantity }) => ({
          lotId: String(lot.id),
          name: String(lot.name),
          expirationDate: lot.expirationDate == null ? null : String(lot.expirationDate),
          removalDate: lot.removalDate == null ? null : String(lot.removalDate),
          quantity: String(quantity),
        })),
    })
  }
  return { expiredOnly: out.length > 0 && out.every((line) => line.covered === true), lines: out }
}

export const expiredLotShortfallEffects = [
  'read:stock.Lot',
  'read:stock.Quant',
  'read:stock.Location',
  'read:product.Product',
  'read:product.Template',
]
