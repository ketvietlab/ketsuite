import { text } from '@ketvietlab/ketjs'
import type { RouteEntry } from '@ketvietlab/ketjs'
import { adminPage } from '../../../backend/screen.ts'
import { exportVariantList } from './export.ts'
import { VARIANT_EXPORT_PATH, VARIANT_LIST_PATH } from './paths.ts'
import { variantsScreen } from './shell.tsx'

export const variantRoutes: Record<string, RouteEntry> = {
  [VARIANT_LIST_PATH]: (ctx) => async (url, req) => {
    if (req.method !== 'GET') return text('GET', { status: 405 })
    const live = (await ctx.live(req)).functions
    // `live` is the same for every viewer; what this one may do is their allow-list.
    const may = async (name: string) => Boolean(live[name]) && (await ctx.allows(name, url, req))
    const read = (await may('stock_backend.searchProductVariants'))
      ? 'stock_backend.searchProductVariants'
      : 'product_backend.searchVariants'
    return adminPage(ctx, url, req, {
      title: 'product_backend.variantList.title',
      body: (_, frame) => variantsScreen(_, { ...frame, chrome: {} }, url, read),
    })
  },
  [VARIANT_EXPORT_PATH]: (ctx) => (url, req) => exportVariantList(ctx, url, req),
}
