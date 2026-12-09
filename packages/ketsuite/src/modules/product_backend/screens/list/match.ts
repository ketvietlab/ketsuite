import { from, ilike, inArray, or } from '@ketvietlab/ketjs'
import type { Ctx } from '@ketvietlab/ketjs'
import { validGtin } from '../../../product/identity/barcodes.ts'
import { fold } from '../../../product/search/text-fold.ts'

const wildcard = (value: string): string => value.replace(/[\\%_]/g, '\\$&')

/**
 * The templates a typed search finds: by name and description, and by the codes and barcodes of
 * their variants and packagings. Names are matched with accents folded in memory: production
 * databases use the C collation, where ilike folds ASCII only and "mat na" would miss "Mặt nạ".
 */
export const matchingTemplates = async (ctx: Ctx, q: string): Promise<string[]> => {
  if (!q) return []
  const needle = fold(q)
  const T = ctx.table('product.Template')
  const names = (await ctx.db.all(from(T).select(T.id!, T.name!, T.description!))).flatMap((row) =>
    fold(String(row.name ?? '')).includes(needle) || fold(String(row.description ?? '')).includes(needle)
      ? [String(row.id)]
      : [],
  )
  const P = ctx.table('product.Product')
  const pattern = `%${wildcard(q)}%`
  const barcodePattern = validGtin(q) ? `%${q.replace(/^0+/, '') || q}%` : pattern
  const U = ctx.table('product.ProductUom')
  const packs = await ctx.db.all(
    from(U)
      .select(U.productId!)
      .where(ilike(U.barcode!, barcodePattern, true)),
  )
  const rows = await ctx.db.all(
    from(P)
      .select(P.templateId!)
      .where(
        or(
          ilike(P.defaultCode!, pattern, true),
          ilike(P.barcode!, barcodePattern, true),
          inArray(
            P.id!,
            packs.map((row) => String(row.productId)),
          ),
        ),
      ),
  )
  return [...names, ...new Set(rows.map((row) => String(row.templateId)))]
}
