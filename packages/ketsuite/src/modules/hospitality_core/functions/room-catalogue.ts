import { asc, eq, from, ilike, inArray, likeLiteral, or } from '@ketvietlab/ketjs'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { hasPropertyScope, readRecord } from './command.ts'
import type { HospitalityCollectionDefinition } from './collection-search.ts'
import { foldLookupText as fold } from './lookup-text.ts'

const limit = 1000

async function selectedProperty(ctx: Ctx, id: string | null) {
  if (!id || !ctx.scope.company) return null
  const property = await readRecord(ctx, 'hospitality_core.Property', id)
  return property && hasPropertyScope(ctx, property) ? property : null
}

async function relatedRows(ctx: Ctx, model: string, propertyId: string | null) {
  const T = ctx.table(`hospitality_core.${model}`)
  const P = ctx.table('hospitality_core.Property')
  const properties = await ctx.db.all(
    from(P)
      .select(P.id, P.branchId!)
      .where(
        ...(ctx.scope.company ? [eq(P.companyId!, ctx.scope.company)] : []),
        ...(propertyId ? [eq(P.id, propertyId)] : []),
        ...(ctx.scope.branches ? [inArray(P.branchId!, ctx.scope.branches)] : []),
      )
      .orderBy(asc(P.id))
      .limit(limit + 1),
  )
  if (!properties.length) return { rows: [] as Row[], partial: false }
  const rows = await ctx.db.all(
    from(T)
      .select(T.id, T.name!, T.code!, T.active!, ...(model === 'Floor' ? [T.buildingId!] : []))
      .where(
        inArray(
          T.propertyId!,
          properties.slice(0, limit).map((row) => row.id),
        ),
        ...(ctx.scope.company ? [eq(T.companyId!, ctx.scope.company)] : []),
      )
      .orderBy(asc(T.name!), asc(T.id!))
      .limit(limit + 1),
  )
  return { rows: rows.slice(0, limit), partial: rows.length > limit || properties.length > limit }
}

/** Usage and cleaning are different facts. Existing searchRooms callers retain cleaning facets. */
export function roomCatalogueDefinition(
  base: HospitalityCollectionDefinition,
): HospitalityCollectionDefinition {
  return {
    ...base,
    state: 'active',
    states: ['all', 'active', 'inactive'],
    booleanState: { true: 'active', false: 'inactive' },
    searchCondition: async (ctx, search, propertyId) => {
      const R = ctx.table('hospitality_core.Room')
      const [types, buildings, floors] = await Promise.all(
        ['RoomType', 'Building', 'Floor'].map((model) => relatedRows(ctx, model, propertyId)),
      )
      const ids = (rows: Row[]) =>
        rows
          .filter((row) => fold(`${row.name} ${row.code ?? ''}`).includes(fold(search)))
          .map((row) => row.id)
      return {
        condition: or(
          ilike(R.code, `%${likeLiteral(search)}%`, true),
          ilike(R.name, `%${likeLiteral(search)}%`, true),
          inArray(R.roomTypeId, ids(types!.rows)),
          inArray(R.buildingId!, ids(buildings!.rows)),
          inArray(R.floorId!, ids(floors!.rows)),
        ),
        partial: [types, buildings, floors].some((value) => value!.partial),
      }
    },
  }
}

/** Bounded choices are returned by the same paged read, never an SSR preload of the rooms. */
export async function roomCatalogueFilters(ctx: Ctx, propertyId: string | null) {
  const empty = { propertyId, roomTypes: [], floors: [], partial: false }
  if (!(await selectedProperty(ctx, propertyId))) return empty
  const [types, buildings, floors] = await Promise.all(
    ['RoomType', 'Building', 'Floor'].map((model) => relatedRows(ctx, model, propertyId)),
  )
  const names = new Map(buildings!.rows.map((row) => [row.id, row.name]))
  return {
    propertyId,
    roomTypes: types!.rows.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      active: row.active === true,
    })),
    floors: floors!.rows.map((row) => ({
      id: String(row.id),
      name: [names.get(row.buildingId), row.name].filter(Boolean).join(' · '),
      active: row.active === true,
    })),
    partial: [types, buildings, floors].some((value) => value!.partial),
  }
}

/** Only the current page's admitted types contribute bed facts; corrupt legacy references stay closed. */
export async function roomCatalogueRows(ctx: Ctx, rows: Row[]) {
  const ids = [...new Set(rows.map((row) => row.roomTypeId).filter(Boolean))]
  const T = ctx.table('hospitality_core.RoomType')
  const types = ids.length
    ? await ctx.db.all(
        from(T)
          .select(T.id, T.propertyId!)
          .where(inArray(T.id, ids), ...(ctx.scope.company ? [eq(T.companyId!, ctx.scope.company)] : []))
          .limit(100),
      )
    : []
  const properties = new Map(types.map((row) => [row.id, row.propertyId]))
  const related = async (model: 'Building' | 'Floor', field: 'buildingId' | 'floorId') => {
    const relatedIds = [...new Set(rows.map((row) => row[field]).filter(Boolean))]
    const M = ctx.table(`hospitality_core.${model}`)
    const values = relatedIds.length
      ? await ctx.db.all(
          from(M)
            .select(M.id, M.propertyId!, ...(model === 'Floor' ? [M.buildingId!] : []))
            .where(
              inArray(M.id, relatedIds),
              ...(ctx.scope.company ? [eq(M.companyId!, ctx.scope.company)] : []),
            )
            .limit(100),
        )
      : []
    return new Map(values.map((row) => [row.id, row]))
  }
  const [buildings, floors] = await Promise.all([
    related('Building', 'buildingId'),
    related('Floor', 'floorId'),
  ])
  const admitted = [
    ...new Set(
      rows.filter((row) => properties.get(row.roomTypeId) === row.propertyId).map((row) => row.roomTypeId),
    ),
  ]
  const B = ctx.table('hospitality_core.Bed')
  const beds = admitted.length
    ? await ctx.db.all(
        from(B)
          .select(B.roomTypeId, B.type, B.quantity)
          .where(
            inArray(B.roomTypeId, admitted),
            ...(ctx.scope.company ? [eq(B.companyId!, ctx.scope.company)] : []),
          )
          .orderBy(asc(B.roomTypeId), asc(B.type))
          .limit(limit + 1),
      )
    : []
  const partial = beds.length > limit
  return {
    partial,
    rows: rows.map((row) => ({
      ...row,
      ...(buildings.get(row.buildingId)?.propertyId === row.propertyId ? {} : { building: null }),
      ...(floors.get(row.floorId)?.propertyId === row.propertyId &&
      floors.get(row.floorId)?.buildingId === row.buildingId
        ? {}
        : { floor: null }),
      ...(properties.get(row.roomTypeId) === row.propertyId
        ? {
            roomBeds: partial
              ? []
              : beds
                  .filter((bed) => bed.roomTypeId === row.roomTypeId)
                  .map((bed) => ({ type: bed.type, quantity: bed.quantity })),
          }
        : { roomType: null, roomBeds: [] }),
    })),
  }
}
