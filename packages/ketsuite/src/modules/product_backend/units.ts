// Units of measure, the domain side: the rows, their usage and the filtered page. A unit is a
// reference unit or counts `relativeFactor` of another (there are no categories); its family is
// the reference unit at the top of that chain. The Units screen (screens/units/) reads them for
// its list and its record modal, and the catalogue search reads them too, so they stay here.
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { fold } from '../product/search/text-fold.ts'

export type UnitUsage = Record<string, { products: number; packagings: number }>

export type UnitRow = {
  id: string
  name: string
  /** The unit this one counts, null for a reference unit. */
  referenceId: string | null
  reference: string | null
  /** How many of `reference` one of this unit holds, as stored; null for a reference unit. */
  factor: string | null
  /** The reference unit at the top of its chain, which names the family. */
  familyId: string
  family: string
  /** How many of the family's reference unit one of this unit holds. */
  rootQuantity: number
  /** Active products whose own unit this is, and products packed in it. */
  products: number
  packagings: number
  active: boolean
  /** Stock or documents count in this unit: its conversion is fixed. */
  locked: boolean
}

export type UnitKind = 'all' | 'reference' | 'derived'
export type UnitQuery = {
  q: string
  status: 'active' | 'archived' | 'all'
  /** Reference units, or the units that count in another (conversions and packagings). */
  kind: UnitKind
  page: number
  pageSize: number
}

export type UnitAnswer = {
  query: UnitQuery
  total: number
  page: number
  pages: number
  rows: UnitRow[]
  counts: { active: number; archived: number }
  /** No unit at all yet, which is not the same as none matching. */
  isEmpty: boolean
}

export const UNIT_PAGE_SIZE = 50

/**
 * How many products use each unit: as their own unit (active products only, the ones a
 * sale can still name) and as a packaging. The caller declares the two reads.
 */
export const readUnitUsage = async (ctx: Ctx): Promise<UnitUsage> => {
  const usage: UnitUsage = {}
  const count = (id: unknown, key: 'products' | 'packagings') => {
    if (id == null) return
    usage[String(id)] ??= { products: 0, packagings: 0 }
    usage[String(id)]![key] += 1
  }
  for (const template of await ctx.db.select('product.Template', { active: true }))
    count(template.uomId, 'products')
  for (const link of await ctx.db.select('product.TemplateUom')) count(link.uomId, 'packagings')
  return usage
}

const rootIdOf = (unit: Row): string =>
  String(unit.parentPath ?? '')
    .split('/')
    .filter(Boolean)[0] ?? String(unit.id)

/** Every unit as a list row, families together and each in the order of what it holds. */
export const unitRowsOf = (units: readonly Row[], usage: UnitUsage): UnitRow[] => {
  const byId = new Map(units.map((unit) => [String(unit.id), unit]))
  return units
    .map((unit) => {
      const id = String(unit.id)
      const root = byId.get(rootIdOf(unit)) ?? unit
      const reference = unit.relativeUomId == null ? undefined : byId.get(String(unit.relativeUomId))
      return {
        id,
        name: String(unit.name ?? id),
        referenceId: unit.relativeUomId == null ? null : String(unit.relativeUomId),
        reference: reference ? String(reference.name) : null,
        factor: unit.relativeUomId == null ? null : String(unit.relativeFactor),
        familyId: String(root.id),
        family: String(root.name ?? root.id),
        rootQuantity: (Number(unit.absoluteFactor) || 1) / (Number(root.absoluteFactor) || 1),
        products: usage[id]?.products ?? 0,
        packagings: usage[id]?.packagings ?? 0,
        active: unit.active !== false,
        locked: unit.locked === true,
      }
    })
    .sort(
      (a, b) =>
        fold(a.family).localeCompare(fold(b.family)) ||
        a.familyId.localeCompare(b.familyId) ||
        a.rootQuantity - b.rootQuantity ||
        fold(a.name).localeCompare(fold(b.name)),
    )
}

/** One page of the units matching a query; the counts ignore the status filter they feed. */
export const unitAnswer = (
  rows: readonly UnitRow[],
  input: { q?: unknown; status?: unknown; kind?: unknown; page?: unknown; pageSize?: unknown },
): UnitAnswer => {
  const status = input.status === 'archived' || input.status === 'all' ? input.status : 'active'
  const kind: UnitKind = input.kind === 'reference' || input.kind === 'derived' ? input.kind : 'all'
  const q = String(input.q ?? '')
    .trim()
    .slice(0, 100)
  const pageSize = Math.min(Math.max(Math.trunc(Number(input.pageSize)) || UNIT_PAGE_SIZE, 1), 100)
  const needle = fold(q)
  const matching = rows.filter(
    (row) =>
      (kind === 'all' || (kind === 'reference') === (row.referenceId === null)) &&
      (!needle || fold(row.name).includes(needle) || fold(row.family).includes(needle)),
  )
  const shown = status === 'all' ? matching : matching.filter((row) => row.active === (status === 'active'))
  const pages = Math.max(1, Math.ceil(shown.length / pageSize))
  const page = Math.min(Math.max(Math.trunc(Number(input.page)) || 1, 1), pages)
  return {
    query: { q, status, kind, page, pageSize },
    total: shown.length,
    page,
    pages,
    rows: shown.slice((page - 1) * pageSize, page * pageSize),
    counts: {
      active: matching.filter((row) => row.active).length,
      archived: matching.filter((row) => !row.active).length,
    },
    isEmpty: rows.length === 0,
  }
}

/** Shared by the unit collection and the catalogue search. */
export async function readUnits(ctx: Ctx, input: Parameters<typeof unitAnswer>[1]) {
  return unitAnswer(unitRowsOf(await ctx.db.select('uom.Unit'), await readUnitUsage(ctx)), input)
}
