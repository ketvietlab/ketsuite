import { and, asc, desc, eq, from, ilike, inArray, likeLiteral, or } from '@ketvietlab/ketjs'
import type { Ctx, Expr, Row } from '@ketvietlab/ketjs'
import { readByIds } from './stay-book.ts'

/** Bound every related-key lookup; a truncated search is never reported as exhaustive. */
export const SERVICE_SEARCH_LIMIT = 500
export const SERVICE_WORKLIST_LIMIT = 2000

/** No ledger is loaded: at most one active-charge group per service and guest bill. */
export async function prepareServiceWorklist(ctx: Ctx, base: ReturnType<typeof from>) {
  const E = ctx.table('hospitality_core.ExtraLine')
  const rows = await ctx.db.all(
    base
      .select(E.id, E.propertyId, E.folioId, E.active, E.fulfillmentKind)
      .orderBy(desc(E.createdAt!), asc(E.id))
      .limit(SERVICE_WORKLIST_LIMIT + 1),
  )
  const shown = rows.slice(0, SERVICE_WORKLIST_LIMIT)
  const folios = await readByIds(
    ctx,
    'hospitality_core.Folio',
    shown.map((row) => row.folioId),
    ['id', 'propertyId', 'state'],
  )
  const C = ctx.table('hospitality_core.Charge')
  const groups = shown.length
    ? await ctx.db.group(
        from(C)
          .where(
            eq(C.companyId!, ctx.scope.company),
            inArray(
              C.extraLineId!,
              shown.map((row) => row.id),
            ),
            eq(C.state!, 'active'),
          )
          .groupBy({ col: C.extraLineId! }, { col: C.folioId! })
          .aggregate({ fn: 'count', as: 'charges' })
          .limit(SERVICE_WORKLIST_LIMIT + 1),
      )
    : []
  const billed = new Set(groups.map((group) => JSON.stringify(group.key)))
  const charged = shown
    .filter((row) => billed.has(JSON.stringify([row.id, row.folioId])))
    .map((row) => row.id)
  const pending = shown
    .filter(
      (row) =>
        row.active &&
        row.fulfillmentKind === 'external_stock' &&
        !charged.includes(row.id) &&
        folios.get(row.folioId)?.state === 'open' &&
        folios.get(row.folioId)?.propertyId === row.propertyId,
    )
    .map((row) => row.id)
  return {
    condition: inArray(
      E.id,
      shown.map((row) => row.id),
    ),
    states: {
      charged: inArray(E.id, charged),
      pending: inArray(E.id, pending),
      uncertain: inArray(E.id, []),
    },
    partial: rows.length > SERVICE_WORKLIST_LIMIT || groups.length > SERVICE_WORKLIST_LIMIT,
  }
}

export async function serviceTargetMatches(ctx: Ctx, search: string, propertyId?: unknown) {
  let partial = false
  const bounded = async (query: ReturnType<typeof from>): Promise<Row[]> => {
    const rows = await ctx.db.all(query.limit(SERVICE_SEARCH_LIMIT + 1))
    partial ||= rows.length > SERVICE_SEARCH_LIMIT
    return rows.slice(0, SERVICE_SEARCH_LIMIT)
  }
  const P = ctx.table('hospitality_core.Property')
  let properties = from(P).select(P.id).where(eq(P.companyId!, ctx.scope.company))
  if (ctx.scope.branches) properties = properties.where(inArray(P.branchId!, ctx.scope.branches))
  if (propertyId) properties = properties.where(eq(P.id, propertyId))
  const propertyIds = (await bounded(properties.orderBy(asc(P.id)))).map((row) => row.id)
  if (!propertyIds.length) return { reservations: [], stays: [], partial }
  const pattern = `%${likeLiteral(search.trim().slice(0, 200))}%`
  const G = ctx.table('partner.Partner')
  // Partners are tenant-shared. Only their ids enter company/property-scoped
  // reservation/stay predicates; names from other properties are never returned.
  const guests = (
    await bounded(
      from(G)
        .select(G.id)
        .where(ilike(G.name!, pattern, true))
        .orderBy(asc(G.id)),
    )
  ).map((row) => row.id)
  const R = ctx.table('hospitality_core.Room')
  const rooms = (
    await bounded(
      from(R)
        .select(R.id)
        .where(
          eq(R.companyId!, ctx.scope.company),
          inArray(R.propertyId!, propertyIds),
          eq(R.code!, search.trim()),
        )
        .orderBy(asc(R.id)),
    )
  ).map((row) => row.id)
  const S = ctx.table('hospitality_core.Stay')
  const scopedStays = from(S)
    .select(S.id)
    .where(eq(S.companyId!, ctx.scope.company), inArray(S.propertyId!, propertyIds))
  const stays = (
    await bounded(
      scopedStays
        .where(
          or(
            ilike(S.code!, pattern, true),
            inArray(S.partnerId!, guests),
            and(eq(S.state!, 'checked_in'), inArray(S.currentRoomId!, rooms)),
          ),
        )
        .orderBy(asc(S.id)),
    )
  ).map((row) => row.id)
  const B = ctx.table('hospitality_core.Reservation')
  const reservations = (
    await bounded(
      from(B)
        .select(B.id)
        .where(
          eq(B.companyId!, ctx.scope.company),
          inArray(B.propertyId!, propertyIds),
          or(
            ilike(B.code!, pattern, true),
            ilike(B.channelRef!, pattern, true),
            ilike(B.externalId!, pattern, true),
            inArray(B.partnerId!, guests),
            inArray(B.stayId!, stays),
          ),
        )
        .orderBy(asc(B.id)),
    )
  ).map((row) => row.id)
  const relatedStays = reservations.length
    ? (await bounded(scopedStays.where(inArray(S.reservationId!, reservations)).orderBy(asc(S.id)))).map(
        (row) => row.id,
      )
    : []
  return { reservations, stays: [...new Set([...stays, ...relatedStays])], partial }
}

export async function serviceSearchCondition(ctx: Ctx, search: string, propertyId: string | null) {
  const matches = await serviceTargetMatches(ctx, search, propertyId)
  const E = ctx.table('hospitality_core.ExtraLine')
  return {
    condition: or(
      ilike(E.description!, `%${likeLiteral(search)}%`, true),
      inArray(E.reservationId!, matches.reservations),
      inArray(E.stayId!, matches.stays),
    ),
    partial: matches.partial,
  }
}

export function serviceStateCondition(table: ReturnType<Ctx['table']>, state: string): Expr {
  if (state === 'stock') return and(eq(table.active!, true), eq(table.fulfillmentKind!, 'external_stock'))
  if (state === 'per_night' || state === 'per_unit')
    return and(eq(table.active!, true), eq(table.recurrence!, state))
  return eq(table.active!, state === 'active')
}
