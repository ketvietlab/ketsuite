/**
 * A company's default pricelist and the one a new tenant starts with.
 *
 * There is no default flag: the default is the company's first active pricelist by sequence, then
 * id (D14). Sales falls back to it when a customer has no pricelist of their own, and the quotation
 * form shows it chosen. A pricelist with no rule prices every product at its listed sale price.
 */
type PricelistRow = { id?: unknown; sequence?: unknown; active?: unknown }

// Stores answer a boolean as true/false, 1/0 or 't'/'f'; a missing value is active.
const isActive = (value: unknown) => ![false, 0, '0', 'f', 'false'].includes(value as never)

/** The company's default pricelist among its pricelists, or null when none is active. */
export const defaultPricelistId = (rows: readonly PricelistRow[]): string | null => {
  const [first] = rows
    .filter((row) => isActive(row.active))
    .sort(
      (a, b) => Number(a.sequence ?? 0) - Number(b.sequence ?? 0) || String(a.id).localeCompare(String(b.id)),
    )
  return first ? String(first.id) : null
}

/**
 * Before the pricelists people create (`pricing.savePricelist` defaults to 16), so it stays the
 * default until someone gives another pricelist a lower sequence or archives this one.
 */
export const DEFAULT_PRICELIST_SEQUENCE = 10

export const DEFAULT_PRICELIST_NAMES = { vi: 'Bảng giá chung', en: 'Default price list' } as const

/** The `pricing.savePricelist` input for a company's default pricelist. */
export type DefaultPricelistInput = { id: string; name: string; sequence: number }

/** The fixed id of a company's default pricelist: a rerun finds it even after a rename. */
export const defaultPricelistIdFor = (companyId: string) => `pricing-default-${companyId}`

/**
 * The default pricelist a company still needs, or null. A company that has any pricelist, active or
 * archived, the default renamed included, keeps what it has: a rerun never adds a second one nor
 * rewrites a name, sequence or rule someone changed. The currency is left to `savePricelist`, which
 * takes the company's.
 */
export const planDefaultPricelist = (
  companyId: string,
  existing: readonly PricelistRow[],
  locale: string,
): DefaultPricelistInput | null => {
  if (existing.length) return null
  const language = String(locale).toLowerCase().startsWith('en') ? 'en' : 'vi'
  return {
    id: defaultPricelistIdFor(companyId),
    name: DEFAULT_PRICELIST_NAMES[language],
    sequence: DEFAULT_PRICELIST_SEQUENCE,
  }
}
