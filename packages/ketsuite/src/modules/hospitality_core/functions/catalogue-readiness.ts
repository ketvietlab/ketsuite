import { eq, from, inArray, isNull } from '@ketvietlab/ketjs'
import type { Ctx, Row } from '@ketvietlab/ketjs'

export function missingContentReasons(input: {
  property: Row
  locales: Row[]
  roomTypes: Row[]
  imageCount: number
  primary: boolean
  roomImages: Map<unknown, number>
  policy: Row | null
}) {
  const { property, locales, roomTypes, imageCount, primary, roomImages, policy } = input
  const missing: Array<{ code: string; roomTypeId?: string; name?: string }> = []
  const propertyLocales = locales.filter((row) => !row.roomTypeId)
  for (const locale of ['vi', 'en'])
    if (
      !propertyLocales.some((row) => row.locale === locale && String(row.description ?? '').trim()) &&
      !(locale === 'vi' && String(property.description ?? '').trim())
    )
      missing.push({ code: `description_${locale}` })
  if (imageCount < 5) missing.push({ code: 'property_images' })
  if (!primary) missing.push({ code: 'primary_image' })
  if (!roomTypes.some((row) => row.active)) missing.push({ code: 'room_types' })
  for (const type of roomTypes.filter((row) => row.active))
    if (Number(roomImages.get(type.id) ?? 0) < 3)
      missing.push({ code: 'room_type_images', roomTypeId: String(type.id), name: String(type.name) })
  if (!property.defaultCheckIn || !property.defaultCheckOut) missing.push({ code: 'check_in_out' })
  if (policy?.active !== true) missing.push({ code: 'cancellation_policy' })
  return missing
}

/** Aggregate only children of the already scoped room-type page; never load images or room payloads. */
export async function enrichRoomTypeReadiness(ctx: Ctx, rows: Row[]): Promise<Row[]> {
  if (!rows.length) return rows
  const ids = rows.map((row) => row.id),
    R = ctx.table('hospitality_core.Room'),
    I = ctx.table('hospitality_core.ContentImage')
  const [rooms, images] = await Promise.all([
    ctx.db.group(
      from(R)
        .where(eq(R.companyId!, ctx.scope.company), inArray(R.roomTypeId, ids), eq(R.active, true))
        .groupBy({ col: R.roomTypeId }),
    ),
    ctx.db.group(
      from(I)
        .where(eq(I.companyId!, ctx.scope.company), inArray(I.roomTypeId!, ids))
        .groupBy({ col: I.roomTypeId! }),
    ),
  ])
  const roomCounts = new Map(rooms.map((row) => [row.key[0], Number(row.count)])),
    imageCounts = new Map(images.map((row) => [row.key[0], Number(row.count)]))
  return rows.map((row) => ({
    ...row,
    roomCount: roomCounts.get(row.id) ?? 0,
    photoCount: imageCounts.get(row.id) ?? 0,
    photoState: Number(imageCounts.get(row.id) ?? 0) >= 3 ? 'sufficient' : 'missing',
  }))
}

/** The workbench and list share the same content rules; only the list's scoped page is inspected. */
export async function enrichPropertyReadiness(ctx: Ctx, rows: Row[]): Promise<Row[]> {
  if (!rows.length) return rows
  const ids = rows.map((row) => row.id),
    P = ctx.table('hospitality_core.Property'),
    T = ctx.table('hospitality_core.RoomType'),
    L = ctx.table('hospitality_core.ContentLocale'),
    I = ctx.table('hospitality_core.ContentImage'),
    C = ctx.table('hospitality_core.CancellationPolicy')
  const [properties, types, locales, images, primaries] = await Promise.all([
    ctx.db.all(
      from(P)
        .select(P.id, P.description!, P.defaultCheckIn!, P.defaultCheckOut!, P.defaultCancellationPolicyId!)
        .where(eq(P.companyId!, ctx.scope.company), inArray(P.id, ids)),
    ),
    ctx.db.all(
      from(T)
        .select(T.id, T.propertyId, T.active)
        .where(eq(T.companyId!, ctx.scope.company), inArray(T.propertyId, ids), eq(T.active, true)),
    ),
    ctx.db.all(
      from(L)
        .select(L.propertyId, L.roomTypeId!, L.locale, L.description)
        .where(
          eq(L.companyId!, ctx.scope.company),
          inArray(L.propertyId, ids),
          isNull(L.roomTypeId!),
          inArray(L.locale, ['vi', 'en']),
        ),
    ),
    ctx.db.group(
      from(I)
        .where(eq(I.companyId!, ctx.scope.company), inArray(I.propertyId!, ids), isNull(I.roomTypeId!))
        .groupBy({ col: I.propertyId! }),
    ),
    ctx.db.group(
      from(I)
        .where(
          eq(I.companyId!, ctx.scope.company),
          inArray(I.propertyId!, ids),
          isNull(I.roomTypeId!),
          eq(I.primary, true),
        )
        .groupBy({ col: I.propertyId! }),
    ),
  ])
  const [roomImages, policies] = await Promise.all([
    ctx.db.group(
      from(I)
        .where(
          eq(I.companyId!, ctx.scope.company),
          inArray(
            I.roomTypeId!,
            types.map((row) => row.id),
          ),
        )
        .groupBy({ col: I.roomTypeId! }),
    ),
    ctx.db.all(
      from(C)
        .select(C.id, C.active)
        .where(
          eq(C.companyId!, ctx.scope.company),
          inArray(C.id, properties.map((row) => row.defaultCancellationPolicyId).filter(Boolean)),
        ),
    ),
  ])
  const imageCounts = new Map(images.map((row) => [row.key[0], Number(row.count)])),
    primaryCounts = new Map(primaries.map((row) => [row.key[0], Number(row.count)])),
    roomImageCounts = new Map(roomImages.map((row) => [row.key[0], Number(row.count)])),
    propertyRows = new Map(properties.map((row) => [row.id, row])),
    policyRows = new Map(policies.map((row) => [row.id, row]))
  return rows.map((row) => {
    const property = propertyRows.get(row.id)
    return {
      ...row,
      missingContentCount: property
        ? missingContentReasons({
            property,
            locales: locales.filter((item) => item.propertyId === row.id),
            roomTypes: types.filter((item) => item.propertyId === row.id),
            imageCount: imageCounts.get(row.id) ?? 0,
            primary: Number(primaryCounts.get(row.id) ?? 0) > 0,
            roomImages: roomImageCounts,
            policy: policyRows.get(property.defaultCancellationPolicyId) ?? null,
          }).length
        : null,
    }
  })
}
