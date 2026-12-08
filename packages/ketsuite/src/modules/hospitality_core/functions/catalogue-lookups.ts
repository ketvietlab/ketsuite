import { and, asc, defineFn, eq, from, gt, ilike, likeLiteral, or, inArray } from '@ketvietlab/ketjs'
import type { Ctx, FnSpec, Row } from '@ketvietlab/ketjs'
import { hasPropertyScope, readRecord } from './command.ts'
import { amenityProperties } from './amenity-access.ts'
import { foldLookupText } from './lookup-text.ts'

/** Stream a scoped lookup in bounded keyset pages; a first-page filter would miss later matches. */
export async function foldedChoices(
  ctx: Ctx,
  base: ReturnType<typeof from>,
  table: ReturnType<Ctx['table']>,
  input: string,
  limit: number,
): Promise<Row[]> {
  const search = foldLookupText(input)
  const fields = ['code', 'name'].filter((field) => table.$columns.includes(field))
  // Digits safely narrow numbered-room searches. Letters can have composed or
  // decomposed accents, so verify them after reading instead of relying on a
  // database collation/extension. Stop as soon as the requested matches are found.
  const anchors = [...search].filter((character) => /^[0-9]$/.test(character))
  const pattern = `%${anchors.map(likeLiteral).join('%')}%`
  const query = base.where(or(...fields.map((field) => ilike(table[field]!, pattern, true))))
  const selected: Row[] = []
  let cursor: Row | undefined
  while (selected.length < limit) {
    const page = await ctx.db.all(
      (cursor
        ? query.where(
            or(gt(table.name!, cursor.name), and(eq(table.name!, cursor.name), gt(table.id, cursor.id))),
          )
        : query
      )
        .orderBy(asc(table.name!), asc(table.id))
        .limit(100),
    )
    for (const row of page) {
      if (fields.some((field) => foldLookupText(row[field]).includes(search))) selected.push(row)
      if (selected.length === limit) break
    }
    if (page.length < 100) break
    cursor = page.at(-1)
  }
  return selected
}
const definitions = [
  ['lookupPolicies', 'CancellationPolicy'],
  ['lookupRoomAmenities', 'Amenity'],
  ['lookupProperties', 'Property'],
  ['lookupRoomTypes', 'RoomType'],
  ['lookupBuildings', 'Building'],
  ['lookupFloors', 'Floor'],
  ['lookupRooms', 'Room'],
  ['lookupAmenityCategories', 'AmenityCategory'],
] as const
export const catalogueLookupFunctions: Record<string, FnSpec> = Object.fromEntries(
  definitions.map(([name, model]) => [
    name,
    defineFn({
      input: {
        search: 'text?',
        limit: 'int?',
        propertyId: 'id?',
        buildingId: 'id?',
        id: 'id?',
        allProperties: 'bool?',
      },
      effects: [`read:hospitality_core.${model}`, 'read:hospitality_core.Property'],
      handler: async (ctx, args) => {
        const T = ctx.table(`hospitality_core.${model}`)
        const properties =
          model === 'RoomType' && args.allProperties && !args.propertyId ? await amenityProperties(ctx) : null
        let query = from(T)
        if (T.$columns.includes('companyId') && ctx.scope.company)
          query = query.where(eq(T.companyId!, ctx.scope.company))
        if (model !== 'AmenityCategory') query = query.where(eq(T.active!, true))
        if (model === 'Property' && ctx.scope.branches)
          query = query.where(inArray(T.branchId!, ctx.scope.branches))
        if (
          model !== 'Property' &&
          model !== 'AmenityCategory' &&
          model !== 'CancellationPolicy' &&
          model !== 'Amenity'
        ) {
          if (properties) {
            query = query.where(
              inArray(
                T.propertyId!,
                properties.filter((row) => row.active === true).map((row) => row.id),
              ),
            )
          } else {
            if (!args.propertyId) return []
            const property = await readRecord(ctx, 'hospitality_core.Property', args.propertyId)
            if (!property || !hasPropertyScope(ctx, property)) return []
            query = query.where(eq(T.propertyId!, args.propertyId))
          }
        }
        if (model === 'Amenity') query = query.where(eq(T.scope!, 'room'))
        if (model === 'Floor' && args.buildingId) query = query.where(eq(T.buildingId!, args.buildingId))
        if (args.id) query = query.where(eq(T.id, args.id))
        const limit = Math.min(100, Math.max(1, Math.trunc(Number(args.limit) || 20)))
        const search = String(args.search ?? '')
          .trim()
          .slice(0, 200)
        const rows = search
          ? await foldedChoices(ctx, query, T, search, limit)
          : await ctx.db.all(query.orderBy(asc(T.name!), asc(T.id)).limit(limit))
        return rows.map((row) => ({
          ...Object.fromEntries(
            ['id', 'name', 'code', 'propertyId', 'buildingId', 'timezone']
              .filter((key) => key in row)
              .map((key) => [key, row[key]]),
          ),
          ...(properties
            ? {
                name: `${String(properties.find((p) => p.id === row.propertyId)?.name ?? '')} · ${String(row.name)}`,
              }
            : {}),
        }))
      },
    }),
  ]),
)

catalogueLookupFunctions.lookupCleaningStaff = defineFn({
  input: { search: 'text?', limit: 'int?', propertyId: 'id?', id: 'id?' },
  effects: [
    'read:hospitality_core.Property',
    'read:user.User',
    'read:user.Membership',
    'read:user.BranchMembership',
  ],
  handler: async (ctx, args) => {
    if (!args.propertyId || !ctx.manifest.models['user.User']) return []
    const property = await readRecord(ctx, 'hospitality_core.Property', args.propertyId)
    if (!property || !hasPropertyScope(ctx, property)) return []
    const M = ctx.table('user.Membership'),
      B = ctx.table('user.BranchMembership'),
      U = ctx.table('user.User')
    const members = await ctx.db.all(from(M).select(M.userId).where(eq(M.companyId, ctx.scope.company)))
    const branch = property.branchId
      ? await ctx.db.all(from(B).select(B.userId).where(eq(B.branchId, property.branchId)))
      : null
    const ids = members
      .map((row) => row.userId)
      .filter((id) => !branch || branch.some((row) => row.userId === id))
    let query = from(U)
      .select(U.id, U.name)
      .where(inArray(U.id, ids), eq(U.active, true), eq(U.accessKind, 'internal'))
    if (args.id) query = query.where(eq(U.id, args.id))
    const search = String(args.search ?? '')
      .trim()
      .slice(0, 200)
    const limit = Math.min(100, Math.max(1, Math.trunc(Number(args.limit) || 20)))
    return search
      ? foldedChoices(ctx, query, U, search, limit)
      : ctx.db.all(query.orderBy(asc(U.name), asc(U.id)).limit(limit))
  },
})
