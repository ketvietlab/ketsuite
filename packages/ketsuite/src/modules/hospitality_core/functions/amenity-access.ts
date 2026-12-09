import { asc, deleteFrom, eq, from, inArray } from '@ketvietlab/ketjs'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { appendContentChange } from '../content.ts'
import { claimVersion, hasPropertyScope, readRecord, reject } from './command.ts'

export async function amenityProperties(ctx: Ctx) {
  const P = ctx.table('hospitality_core.Property')
  let query = from(P).where(eq(P.companyId!, ctx.scope.company))
  if (ctx.scope.branches) query = query.where(inArray(P.branchId!, ctx.scope.branches))
  return ctx.db.all(query.orderBy(asc(P.id)))
}

/** Current company/branch assignments only; hidden branches are never a replacement input. */
export async function amenityRoomTypes(ctx: Ctx, amenityId: unknown) {
  const properties = await amenityProperties(ctx)
  const T = ctx.table('hospitality_core.RoomType'),
    L = ctx.table('hospitality_core.RoomTypeAmenity')
  const types = properties.length
    ? await ctx.db.all(
        from(T)
          .where(
            eq(T.companyId!, ctx.scope.company),
            inArray(
              T.propertyId,
              properties.map((p) => p.id),
            ),
          )
          .orderBy(asc(T.id)),
      )
    : []
  const links = types.length
    ? await ctx.db.all(
        from(L)
          .where(
            eq(L.companyId!, ctx.scope.company),
            eq(L.amenityId, amenityId),
            inArray(
              L.roomTypeId,
              types.map((t) => t.id),
            ),
          )
          .limit(101),
      )
    : []
  if (links.length > 100) reject('roomTypeIds', 'amenity_assignments')
  return { properties, types, links }
}

/** All writers lock parent -> room type -> amenities in id order. */
export async function lockAmenity(ctx: Ctx, row: Row, changed: boolean) {
  const version = Number(row.version ?? 0)
  const claim = await ctx.db.compareAndSet(
    'hospitality_core.Amenity',
    { id: row.id },
    { version: row.version ?? null, scope: row.scope, active: row.active },
    { version: changed ? version + 1 : (row.version ?? null) },
  )
  if (!('matched' in claim) || !claim.matched) reject('expectedVersion', 'transition_conflict')
}

export async function prepareAmenityRoomTypes(ctx: Ctx, id: unknown, raw: unknown) {
  if (
    !Array.isArray(raw) ||
    raw.length > 100 ||
    raw.some((v) => typeof v !== 'string' || !v) ||
    new Set(raw).size !== raw.length
  )
    reject('roomTypeIds', 'amenity_assignments')
  const selected = raw as string[]
  const scope = await amenityRoomTypes(ctx, id)
  const existing = new Set(scope.links.map((link) => String(link.roomTypeId)))
  for (const key of selected) {
    const type = scope.types.find((row) => row.id === key)
    const property = scope.properties.find((row) => row.id === type?.propertyId)
    if (!type || !property || (!existing.has(key) && (type.active !== true || property.active !== true)))
      reject('roomTypeIds', 'amenity_assignments')
  }
  const affected = scope.types.filter(
    (row) => existing.has(String(row.id)) || selected.includes(String(row.id)),
  )
  for (const property of scope.properties.filter((row) =>
    affected.some((type) => type.propertyId === row.id),
  ))
    await claimVersion(ctx, 'hospitality_core.Property', property, undefined)
  for (const type of affected) await claimVersion(ctx, 'hospitality_core.RoomType', type, undefined)
  return async () => {
    // Parent locks precede the master lock taken by saveAmenity. A link arriving from
    // a previously untouched property makes this attempt stale; never extend lock order.
    const latest = await amenityRoomTypes(ctx, id)
    const master = await readRecord(ctx, 'hospitality_core.Amenity', id)
    if (
      master?.active !== true &&
      selected.some((key) => !latest.links.some((link) => link.roomTypeId === key))
    )
      reject('roomTypeIds', 'amenity_assignments')
    if (latest.links.some((link) => !affected.some((type) => type.id === link.roomTypeId)))
      reject('expectedVersion', 'transition_conflict')
    const L = ctx.table('hospitality_core.RoomTypeAmenity')
    for (const link of latest.links)
      if (!selected.includes(String(link.roomTypeId))) {
        await ctx.db.del(deleteFrom(L).where(eq(L.id, link.id), eq(L.companyId!, ctx.scope.company)))
        const type = affected.find((row) => row.id === link.roomTypeId)!
        await appendContentChange(ctx, {
          propertyId: type.propertyId,
          resourceType: 'room_type',
          resourceId: type.id,
        })
      }
    for (const key of selected)
      if (!latest.links.some((link) => link.roomTypeId === key))
        await ctx.db.insert('hospitality_core.RoomTypeAmenity', {
          id: `${String(id)}:room-type:${key}`,
          amenityId: id,
          roomTypeId: key,
        })
  }
}

export async function assertAmenityScope(ctx: Ctx, id: unknown, scope: unknown) {
  const model = scope === 'room' ? 'PropertyAmenity' : 'RoomTypeAmenity'
  const L = ctx.table(`hospitality_core.${model}`)
  if (await ctx.db.one(from(L).where(eq(L.companyId!, ctx.scope.company), eq(L.amenityId, id))))
    reject('scope', 'amenity_scope_assigned')
}

export async function amenityTarget(ctx: Ctx, target: string, id: unknown) {
  const propertyTarget = target === 'property'
  if (!propertyTarget && target !== 'room_type') reject('target', 'amenity_target')
  const row = await readRecord(
    ctx,
    propertyTarget ? 'hospitality_core.Property' : 'hospitality_core.RoomType',
    id,
  )
  if (!row) reject('targetId', 'target_missing')
  const property = propertyTarget ? row : await readRecord(ctx, 'hospitality_core.Property', row.propertyId)
  if (!property || !hasPropertyScope(ctx, property)) reject('propertyId', 'property_scope')
  return { row, property, propertyTarget }
}
