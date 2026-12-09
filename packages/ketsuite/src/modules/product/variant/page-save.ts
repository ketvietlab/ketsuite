import { KetError } from '@ketvietlab/ketjs'
import type { Ctx } from '@ketvietlab/ketjs'
import { holdsFunction } from '../functions/shared.ts'
import { compareDecimals } from '../../account/money.ts'

/** Called only inside the revisioned product save transaction. Keys are sorted value IDs. */
export async function writeVariantPrices(ctx: Ctx, templateId: unknown, raw: unknown) {
  const refused = () => ({
    ok: false,
    errors: [{ field: 'variantPrices', code: 'product.error.variant.listPrice' }],
  })
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return refused()
  const products = await ctx.db.select('product.Product', { templateId })
  const byKey = new Map(
    products.map((p) => [
      String(p.combinationKey ?? '')
        .split(',')
        .filter(Boolean)
        .sort()
        .join(','),
      p,
    ]),
  )
  const allowed = await holdsFunction(ctx, 'product.saveVariantSetup')
  for (const [key, input] of Object.entries(raw)) {
    const product = byKey.get(key)
    if (!product || product.active === false) return refused()
    const price = input == null || input === '' ? null : String(input)
    if (price !== null && (!/^\d+(\.\d+)?$/.test(price) || compareDecimals(price, '0') < 0)) return refused()
    const held = product.listPriceOverride == null ? null : String(product.listPriceOverride)
    if (price === held || (price !== null && held !== null && compareDecimals(price, held) === 0)) continue
    if (!allowed) throw new KetError({ code: 'E_FN_NOT_PERMITTED', message: 'productFieldLocked' })
    await ctx.db.update('product.Product', { id: product.id }, { listPriceOverride: price })
  }
  return { ok: true }
}
