// What other modules hold of each variant, for its line on the product page: the bill of
// materials that makes it and whether a sale makes it to order (manufacturing), and the ratio
// it is counted by (a deployment's count function, saved with the page). Both are read only
// where their functions are composed and the viewer may call them; otherwise the page has none.

export type VariantBom = {
  id: string
  code: string | null
  version: number
  state: 'draft' | 'review' | 'active'
  quantity: string
  toOrder: boolean
}

export type VariantManufacturing = {
  /** Who may draft a bill of materials gets a way to make one for a variant without. */
  canCreate: boolean
  /** Who may change the products made to order without one sets the switch. */
  canMakeToOrder: boolean
  variants: Record<string, { bom: VariantBom | null; listed: boolean }>
}

/** One variant's count ratio as the deployment's count function answers it. */
export type VariantCount = {
  id: string
  enabled: boolean
  countUnitId: string | null
  pieces: string
  /** What `pieces` equal in the product's own unit, converted as the count function converts it. */
  productWeight: string
  /** The setup as read, sent back on save so a change made meanwhile is not overwritten. */
  state: string
}

export type ProductCountSetup = {
  canConfigure: boolean
  units: Array<{ value: string; label: string }>
  variants: Record<string, VariantCount>
}

type BomRow = {
  id: string
  code?: string | null
  familyCode?: string | null
  productId: string
  productQty: unknown
  type?: string | null
  state: string
  version: number
  toOrder?: boolean | null
}

const ORDER = ['active', 'review', 'draft'] as const

/**
 * The bill of materials a variant's line shows: the one in use that makes it (not a kit), else any
 * in use, else one awaiting approval, else a draft; archived ones never.
 */
export const variantBomOf = (rows: readonly BomRow[]): VariantBom | null => {
  const open = rows.filter((row) => (ORDER as readonly string[]).includes(row.state))
  const chosen =
    open.find((row) => row.state === 'active' && row.type !== 'phantom' && row.type !== 'kit') ??
    ORDER.map((state) => open.find((row) => row.state === state)).find(Boolean)
  if (!chosen) return null
  return {
    id: String(chosen.id),
    code: chosen.code ?? chosen.familyCode ?? null,
    version: Number(chosen.version ?? 1),
    state: chosen.state as VariantBom['state'],
    quantity: String(chosen.productQty ?? '1'),
    toOrder: chosen.toOrder === true,
  }
}

/** Whether a sale of the variant drafts a manufacturing order: its BOM in use says so, or it is listed. */
export const madeToOrder = (facts: { bom: VariantBom | null; listed: boolean }): boolean =>
  (facts.bom?.state === 'active' && facts.bom.toOrder) || facts.listed

type CountRead = {
  data?: {
    applicable?: boolean
    permissions?: { configure?: boolean }
    countUnits?: Array<{ value: string; label: string }>
    products?: Array<Record<string, unknown>>
  }
  messages?: Record<string, string>
} | null

/** The deployment's count read as the page uses it; a product that is not counted has none. */
export const countSetupOf = (read: CountRead): ProductCountSetup | null => {
  const data = read?.data
  if (!data || data.applicable === false) return null
  return {
    canConfigure: data.permissions?.configure === true,
    units: data.countUnits ?? [],
    variants: Object.fromEntries(
      (data.products ?? []).map((row) => [
        String(row.id),
        {
          id: String(row.id),
          enabled: row.enabled === true,
          countUnitId: row.countUnitId == null ? null : String(row.countUnitId),
          pieces: String(row.pieces ?? ''),
          productWeight: String(row.productWeight ?? ''),
          state: String(row.state ?? ''),
        },
      ]),
    ),
  }
}
