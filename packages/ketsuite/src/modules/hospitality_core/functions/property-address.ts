import { asc, defineFn, eq, from, isNull } from '@ketvietlab/ketjs'
import { divisionPath } from '../../address/format.ts'
import { foldLookupText as foldSearch } from './lookup-text.ts'

/** Use the installed, current country catalogue. Reading a form never installs or changes it. */
export const propertyAddressOptionsFunction = defineFn({
  input: { countryCode: 'text?', divisionId: 'id?' },
  output: { divisions: 'json', installed: 'bool', provinceId: 'id?' },
  effects: ['read:address.CurrentCatalog', 'read:address.Division'],
  handler: async (ctx, args) => {
    const P = ctx.table('address.CurrentCatalog')
    const pointer = await ctx.db.one(
      from(P).where(eq(P.countryId, String(args.countryCode || 'VN').toUpperCase())),
    )
    if (!pointer) return { divisions: [], installed: false, provinceId: null }
    const D = ctx.table('address.Division')
    const divisions = await ctx.db.all(
      from(D)
        .select(D.id, D.officialName)
        .where(eq(D.catalogId, pointer.catalogId), eq(D.active, true), isNull(D.parentId))
        .orderBy(asc(D.officialName))
        .limit(1000),
    )
    // A stored ward or a historical division remains visible; never replace it with the first province.
    const path = args.divisionId ? await divisionPath(ctx, String(args.divisionId)) : []
    if (args.divisionId && !divisions.some((row) => row.id === args.divisionId)) {
      if (path.length && path.every((row) => row.countryId === pointer.countryId))
        divisions.push({
          id: String(args.divisionId),
          officialName: path.map((row) => row.officialName).join(', '),
        })
    }
    return {
      divisions,
      installed: true,
      provinceId: path[0]?.countryId === pointer.countryId ? (path[0]?.id ?? null) : null,
    }
  },
})

export const propertyAddressLookupFunction = defineFn({
  input: { countryCode: 'text?', parentId: 'id?', search: 'text?', limit: 'int?', id: 'id?' },
  output: { id: 'id', officialName: 'text' },
  effects: ['read:address.CurrentCatalog', 'read:address.Division'],
  handler: async (ctx, args) => {
    if (!args.parentId) return []
    const P = ctx.table('address.CurrentCatalog')
    const pointer = await ctx.db.one(
      from(P).where(eq(P.countryId, String(args.countryCode || 'VN').toUpperCase())),
    )
    if (!pointer) return []
    const D = ctx.table('address.Division')
    let query = from(D)
      .select(D.id, D.officialName)
      .where(
        eq(D.catalogId, pointer.catalogId),
        eq(D.active, true),
        args.parentId ? eq(D.parentId, args.parentId) : isNull(D.parentId),
      )
    if (args.id) query = query.where(eq(D.id, args.id))
    const limit = Math.min(100, Math.max(1, Number(args.limit ?? 20)))
    const search = foldSearch(String(args.search ?? '').trim())
    // A province has a bounded set of wards. Fold the installed labels consistently
    // across SQLite/PostgreSQL instead of depending on database collation extensions.
    const rows = await ctx.db.all(query.orderBy(asc(D.officialName)).limit(search ? 1000 : limit))
    return search
      ? rows.filter((row) => foldSearch(String(row.officialName)).includes(search)).slice(0, limit)
      : rows
  },
})
