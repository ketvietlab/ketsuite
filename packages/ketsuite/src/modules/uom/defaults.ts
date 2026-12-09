/**
 * The units a new tenant starts with, so the first product can be saved without creating a unit.
 *
 * A family is one relative tree: its reference unit has factor 1 and the others count in it with a
 * fixed factor (a gram is 0.001 kilogram). Counting units with no fixed size (a box, a carton, a set)
 * are references of their own: they serve as a product's unit, and a packaging of a fixed size such as
 * "box of 12" is a unit its owner creates under the product's unit, since a packaging uses a unit
 * from the product's conversion tree.
 *
 * A unit has one name per tenant, so the name follows the tenant's locale. Ids are fixed: a rerun
 * finds what an earlier run created even after a rename.
 */
export type DefaultUnit = {
  id: string
  /** The reference unit this one counts in; absent for a family's reference. */
  reference?: string
  /** How many of the reference make one of this unit, at most three decimals. */
  factor: string
  sequence: number
  names: { vi: string; en: string }
}

export const DEFAULT_UNITS: readonly DefaultUnit[] = [
  // Counting: no fixed conversion between them.
  { id: 'uom-default-unit', factor: '1', sequence: 10, names: { vi: 'Cái', en: 'Unit' } },
  { id: 'uom-default-piece', factor: '1', sequence: 11, names: { vi: 'Chiếc', en: 'Piece' } },
  { id: 'uom-default-item', factor: '1', sequence: 12, names: { vi: 'Quả', en: 'Item' } },
  { id: 'uom-default-set', factor: '1', sequence: 13, names: { vi: 'Bộ', en: 'Set' } },
  { id: 'uom-default-pair', factor: '1', sequence: 14, names: { vi: 'Đôi', en: 'Pair' } },
  { id: 'uom-default-pack', factor: '1', sequence: 15, names: { vi: 'Gói', en: 'Pack' } },
  { id: 'uom-default-box', factor: '1', sequence: 16, names: { vi: 'Hộp', en: 'Box' } },
  { id: 'uom-default-carton', factor: '1', sequence: 17, names: { vi: 'Thùng', en: 'Carton' } },
  // Weight: kilogram.
  { id: 'uom-default-kg', factor: '1', sequence: 20, names: { vi: 'kg', en: 'kg' } },
  {
    id: 'uom-default-g',
    reference: 'uom-default-kg',
    factor: '0.001',
    sequence: 21,
    names: { vi: 'g', en: 'g' },
  },
  {
    id: 'uom-default-tonne',
    reference: 'uom-default-kg',
    factor: '1000',
    sequence: 22,
    names: { vi: 'Tấn', en: 'Tonne' },
  },
  // Volume: litre.
  { id: 'uom-default-litre', factor: '1', sequence: 30, names: { vi: 'Lít', en: 'Litre' } },
  {
    id: 'uom-default-ml',
    reference: 'uom-default-litre',
    factor: '0.001',
    sequence: 31,
    names: { vi: 'ml', en: 'ml' },
  },
  // Length: metre.
  { id: 'uom-default-m', factor: '1', sequence: 40, names: { vi: 'm', en: 'm' } },
  {
    id: 'uom-default-cm',
    reference: 'uom-default-m',
    factor: '0.01',
    sequence: 41,
    names: { vi: 'cm', en: 'cm' },
  },
  {
    id: 'uom-default-mm',
    reference: 'uom-default-m',
    factor: '0.001',
    sequence: 42,
    names: { vi: 'mm', en: 'mm' },
  },
]

/** The `uom.saveUnit` input for one default unit. */
export type DefaultUnitInput = {
  id: string
  name: string
  relativeUomId?: string
  relativeFactor: string
  sequence: number
}

type ExistingUnit = { id?: unknown; name?: unknown; active?: unknown }

// Stores answer a boolean as true/false, 1/0 or 't'/'f'; a missing value is active.
const isActive = (value: unknown) => ![false, 0, '0', 'f', 'false'].includes(value as never)

const key = (name: unknown) =>
  String(name ?? '')
    .trim()
    .toLocaleLowerCase()

/**
 * The default units still missing from a tenant, as `uom.saveUnit` inputs in an order that creates
 * every reference before the units counting in it.
 *
 * A default is present when a unit has its id, or when a unit has its name in either language (the
 * tenant already made it, or renamed it). A present unit is never rewritten, so a rerun keeps every
 * edit. A unit counting in a reference that is present under another id counts in that unit; one whose
 * reference is archived, or is missing and not created here, is left out.
 */
export const planDefaultUnits = (
  existing: readonly ExistingUnit[],
  locale: string,
): { create: DefaultUnitInput[]; present: string[] } => {
  const language = String(locale).toLowerCase().startsWith('en') ? 'en' : 'vi'
  const byId = new Map(existing.map((row) => [String(row.id), row]))
  const byName = new Map(existing.map((row) => [key(row.name), row]))
  // The unit that stands for each default, active or not, as it will be after this plan.
  const resolved = new Map<string, { id: string; active: boolean }>()
  const create: DefaultUnitInput[] = []
  const present: string[] = []
  for (const unit of DEFAULT_UNITS) {
    const match = byId.get(unit.id) ?? byName.get(key(unit.names.vi)) ?? byName.get(key(unit.names.en))
    if (match) {
      resolved.set(unit.id, { id: String(match.id), active: isActive(match.active) })
      present.push(unit.id)
      continue
    }
    const reference = unit.reference ? resolved.get(unit.reference) : undefined
    if (unit.reference && !reference?.active) continue
    create.push({
      id: unit.id,
      name: unit.names[language],
      ...(reference ? { relativeUomId: reference.id } : {}),
      relativeFactor: unit.factor,
      sequence: unit.sequence,
    })
    resolved.set(unit.id, { id: unit.id, active: true })
  }
  return { create, present }
}
