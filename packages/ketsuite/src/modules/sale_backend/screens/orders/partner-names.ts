import type { Route, ServeContext } from '@ketvietlab/ketjs'
import type { AnyRow } from '../../../backend/screen.ts'
import { loadSalePartnerNames } from './collection.ts'

export const partnerNames = async (
  ctx: ServeContext,
  url: URL,
  req: Parameters<Route>[1],
  rows: AnyRow[],
): Promise<Map<string, unknown>> => {
  const ids = [...new Set(rows.map((r) => String(r.partnerId)).filter(Boolean))]
  if (!ids.length || !(await ctx.allows('partner.listPartners', url, req))) return new Map()
  // Explicit-ID lookups are bounded too; resolve every order's customer before
  // visible-field search, including customers beyond the first lookup batch.
  return loadSalePartnerNames(
    ids,
    (batch) =>
      ctx.call('partner.listPartners', { ids: batch, includeArchived: true }, url, req) as Promise<AnyRow[]>,
  )
}
