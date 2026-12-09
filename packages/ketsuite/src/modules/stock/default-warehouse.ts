type Row = Record<string, unknown>

/**
 * The warehouse a new document starts in: the one warehouse the caller is assigned to, or the company's only
 * warehouse when the caller is assigned to none. Anyone who may work in several starts with none chosen, so
 * nobody books into a warehouse by mistake.
 */
export const defaultWarehouseId = (warehouses: readonly Row[]): string | null => {
  const assigned = warehouses.filter((row) => row.assigned === true)
  const pool = assigned.length ? assigned : warehouses
  return pool.length === 1 ? String(pool[0]!.id) : null
}

/**
 * The warehouse a new tenant's company starts with, so the first quotation, receipt or count has somewhere
 * to go. It is the company's default by being its only one: `defaultWarehouseId` picks it for every new
 * document until the company adds another and its people choose. Its id is fixed per company
 * (`<prefix>-<companyId>`), so a rerun finds what an earlier run created even after a rename; the name and
 * code follow the tenant's locale.
 */
export const DEFAULT_WAREHOUSE = {
  idPrefix: 'stock-default-central',
  names: { vi: 'Kho trung tâm', en: 'Central warehouse' },
  codes: { vi: 'KTT', en: 'CW' },
} as const

/**
 * What provision saves for a company that has no warehouse yet, or null when it has one (any one, the
 * default renamed or archived included): provision never adds a second warehouse beside the company's own
 * nor rewrites the one it made.
 */
export const planDefaultWarehouse = (
  companyId: string,
  existing: readonly Row[],
  locale: string,
  branchId: string | null,
): { id: string; name: string; code: string; branchId?: string } | null => {
  if (existing.length) return null
  const lang = locale === 'en' ? 'en' : 'vi'
  return {
    id: `${DEFAULT_WAREHOUSE.idPrefix}-${companyId}`,
    name: DEFAULT_WAREHOUSE.names[lang],
    code: DEFAULT_WAREHOUSE.codes[lang],
    ...(branchId ? { branchId } : {}),
  }
}
