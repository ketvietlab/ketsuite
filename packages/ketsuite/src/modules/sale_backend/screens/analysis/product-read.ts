// What one product sold, a row per variant (P32), opened from the product page: one read for one address.

import type { Route, ServeContext } from '@ketvietlab/ketjs'
import { inLocale } from '../../../backend/screen.ts'
import type { AnyRow } from '../../../backend/screen.ts'
import { optionalRead } from '../../../backend/optional-read.ts'
import { messagesOf } from '../period/read.ts'
import { PRODUCT_ANALYSIS_DAYS, PRODUCT_ANALYSIS_MESSAGE_PREFIXES } from './paths.ts'
import type { ProductAnalysisAnswer } from './types.ts'

type Req = Parameters<Route>[1]

export async function productAnalysisAnswer(
  ctx: ServeContext,
  url: URL,
  req: Req,
  page: URL,
  templateId: string,
): Promise<ProductAnalysisAnswer> {
  const lang = ctx.localeOf(url, req) === 'en' ? 'en' : 'vi'
  const sales = (await ctx.call(
    'sale.productSales',
    { templateId, days: PRODUCT_ANALYSIS_DAYS },
    url,
    req,
  )) as {
    days: number
    variants: Array<{
      productId: string
      quantity: number
      revenue: number
      orders: number
      lastAt: string | null
    }>
  } | null
  const variants = sales
    ? ((await optionalRead<AnyRow[]>(
        ctx,
        'product.listVariants',
        { templateId, includeArchived: true },
        url,
        req,
        [],
      )) as AnyRow[])
    : []
  const named = new Map(variants.map((row) => [String(row.id), row]))
  const live = await ctx.live(req)
  // Revenue follows the product's money rule (P16): who may read costs may read it.
  const money =
    Boolean(live.functions?.['product.listVariantCosts']) &&
    (await ctx.allows('product.listVariantCosts', url, req))
  return {
    lang,
    product: sales ? { name: String(variants[0]?.templateName ?? templateId) } : null,
    days: sales?.days ?? PRODUCT_ANALYSIS_DAYS,
    money,
    rows: (sales?.variants ?? []).map((row) => {
      const variant = named.get(row.productId)
      return {
        id: row.productId,
        variant: String(variant?.displayName ?? row.productId),
        code: String(variant?.defaultCode ?? ''),
        quantity: row.quantity,
        revenue: money ? row.revenue : null,
        orders: row.orders,
        lastAt: row.lastAt,
        href: inLocale(page, `/admin/sales/orders?productId=${encodeURIComponent(row.productId)}`),
      }
    }),
    messages: await messagesOf(ctx, req, lang, PRODUCT_ANALYSIS_MESSAGE_PREFIXES),
  }
}
