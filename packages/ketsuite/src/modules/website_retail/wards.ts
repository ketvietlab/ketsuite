// Finding the ward a shopper types.
//
// A checkout form asks for a ward in the shopper's own spelling: without accents,
// with the province first or last, or only part of a name. The address catalogue
// is shared reference data that changes only when a new version is installed, so
// the folded names of one catalogue version are built once and searched in memory
// instead of asking the database to fold every name on every keystroke.

import { asc, eq, from } from '@ketvietlab/ketjs'
import type { Ctx, Row } from '@ketvietlab/ketjs'

export const WARD_COUNTRY = 'VN'
const MAX_RESULTS = 50

type Ward = {
  id: string
  name: string
  provinceId: string | null
  provinceName: string | null
  folded: string
  foldedName: string
  foldedProvince: string
}

export const fold = (value: unknown): string =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/gu, '')
    .replace(/[đĐ]/gu, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, ' ')
    .trim()

const byCatalog = new Map<string, Promise<Ward[]>>()

/** The catalogue a country's addresses are currently read from, or null when none is installed. */
export const currentCatalogId = async (ctx: Ctx, countryCode = WARD_COUNTRY): Promise<string | null> => {
  const P = ctx.table('address.CurrentCatalog')
  const pointer = await ctx.db.one(from(P).where(eq(P.countryId, countryCode)))
  return pointer ? String(pointer.catalogId) : null
}

const load = async (ctx: Ctx, catalogId: string): Promise<Ward[]> => {
  const D = ctx.table('address.Division')
  const rows = await ctx.db.all(
    from(D)
      .select(D.id, D.parentId, D.officialName, D.level)
      .where(eq(D.catalogId, catalogId), eq(D.active, true))
      .orderBy(asc(D.level), asc(D.officialName)),
  )
  const provinces = new Map<string, Row>()
  for (const row of rows) if (Number(row.level) === 1) provinces.set(String(row.id), row)
  return rows
    .filter((row) => Number(row.level) === 2)
    .map((row) => {
      const province = row.parentId ? provinces.get(String(row.parentId)) : undefined
      const name = String(row.officialName)
      const provinceName = province ? String(province.officialName) : null
      return {
        id: String(row.id),
        name,
        provinceId: province ? String(province.id) : null,
        provinceName,
        folded: fold(`${name} ${provinceName ?? ''}`),
        foldedName: fold(name),
        foldedProvince: fold(provinceName),
      }
    })
}

const wardsOf = (ctx: Ctx, catalogId: string): Promise<Ward[]> => {
  let held = byCatalog.get(catalogId)
  if (!held) {
    held = load(ctx, catalogId)
    byCatalog.set(catalogId, held)
    // A failed read must not stay cached as the answer for this catalogue.
    held.catch(() => byCatalog.delete(catalogId))
  }
  return held
}

export const wardView = (ward: Pick<Ward, 'id' | 'name' | 'provinceId' | 'provinceName'>) => ({
  id: ward.id,
  label: ward.provinceName ? `${ward.name}, ${ward.provinceName}` : ward.name,
  wardName: ward.name,
  provinceId: ward.provinceId,
  provinceName: ward.provinceName,
})

/**
 * Wards whose name and province contain every word typed, best first.
 *
 * A ward whose own name starts with the query ranks above one that only shares
 * a word with it, and a match on the province alone comes last, because typing
 * a province name means "show me its wards" and they should all be reachable.
 */
export const searchWards = async (ctx: Ctx, query: unknown, limit = 20) => {
  const catalogId = await currentCatalogId(ctx)
  if (!catalogId) return []
  const needle = fold(query)
  if (!needle) return []
  const words = needle.split(' ')
  // "Phường Ba Đình" is found as "ba dinh": the kind of ward is not part of what people type first.
  const bare = (name: string) => name.replace(/^(phuong|xa|dac khu|thi tran)\s+/u, '')
  const rank = (ward: Ward): number => {
    if (ward.foldedName === needle || bare(ward.foldedName) === needle) return 0
    if (ward.foldedName.startsWith(needle) || bare(ward.foldedName).startsWith(needle)) return 1
    if (words.every((word) => ward.foldedName.includes(word))) return 2
    if (ward.foldedProvince.startsWith(needle)) return 4
    return 3
  }
  const matches = (await wardsOf(ctx, catalogId)).filter((ward) =>
    words.every((word) => ward.folded.includes(word)),
  )
  return matches
    .map((ward) => ({ ward, rank: rank(ward) }))
    .sort((a, b) => a.rank - b.rank || a.ward.name.localeCompare(b.ward.name, 'vi'))
    .slice(0, Math.min(Math.max(limit, 1), MAX_RESULTS))
    .map(({ ward }) => wardView(ward))
}

/** The ward a checkout names, from the current catalogue only. */
export const wardOf = async (ctx: Ctx, wardId: unknown) => {
  const catalogId = await currentCatalogId(ctx)
  if (!catalogId || !wardId) return null
  return (await wardsOf(ctx, catalogId)).find((ward) => ward.id === String(wardId)) ?? null
}

export const wardEffects = ['read:address.CurrentCatalog', 'read:address.Division']
