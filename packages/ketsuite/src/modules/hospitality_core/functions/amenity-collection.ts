import { asc, eq, from, inArray } from '@ketvietlab/ketjs'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { amenityProperties } from './amenity-access.ts'

/** One batch for the current page; never expose assignments in another branch. */
export async function amenityCollectionRows(ctx: Ctx, rows: Row[]): Promise<Row[]> {
  if (!rows.length) return rows
  const properties = await amenityProperties(ctx)
  const L = ctx.table('hospitality_core.RoomTypeAmenity'),
    T = ctx.table('hospitality_core.RoomType')
  const links = await ctx.db.all(
    from(L)
      .select(L.amenityId, L.roomTypeId)
      .where(
        eq(L.companyId!, ctx.scope.company),
        inArray(
          L.amenityId,
          rows.map((row) => row.id),
        ),
      ),
  )
  const types =
    links.length && properties.length
      ? await ctx.db.all(
          from(T)
            .select(T.id, T.name, T.propertyId)
            .where(
              eq(T.companyId!, ctx.scope.company),
              inArray(T.id, [...new Set(links.map((link) => link.roomTypeId))]),
              inArray(
                T.propertyId,
                properties.map((property) => property.id),
              ),
            )
            .orderBy(asc(T.name), asc(T.id)),
        )
      : []
  return rows.map((row) => ({
    ...row,
    appliesTo: properties
      .map((property) => {
        const names = types
          .filter(
            (type) =>
              type.propertyId === property.id &&
              links.some((link) => link.amenityId === row.id && link.roomTypeId === type.id),
          )
          .map((type) => String(type.name))
        return names.length ? `${String(property.name)}: ${names.join(', ')}` : ''
      })
      .filter(Boolean)
      .join('; '),
  }))
}
