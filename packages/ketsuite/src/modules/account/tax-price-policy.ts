import type { Ctx, Row } from '@ketvietlab/ketjs'

export type TaxPriceMode = 'included' | 'excluded'
export const TAX_PRICE_POLICY_EFFECTS = ['read:account.Defaults', 'read:account.Tax'] as const

export const isTaxPriceMode = (value: unknown): value is TaxPriceMode =>
  value === 'included' || value === 'excluded'

/** Null means legacy taxes disagree: an operator must choose the company's policy. */
export async function companyTaxPriceMode(ctx: Ctx): Promise<TaxPriceMode | null> {
  const defaults = (await ctx.db.select('account.Defaults', { companyId: ctx.scope.company }))[0]
  if (isTaxPriceMode(defaults?.taxPriceMode)) return defaults.taxPriceMode
  const modes = new Set(
    (await ctx.db.select('account.Tax', { companyId: ctx.scope.company })).map(
      (tax) => tax.priceInclude === true,
    ),
  )
  if (modes.size > 1) return null
  return modes.has(true) ? 'included' : 'excluded'
}

/** A document's snapshot is server-owned. Null keeps pre-migration documents reproducible. */
export function taxesWithPriceMode(taxes: readonly Row[], mode: unknown): Row[] {
  return taxes.map((tax) => ({
    ...tax,
    priceInclude: isTaxPriceMode(mode) ? mode === 'included' : tax.priceInclude === true,
  }))
}
