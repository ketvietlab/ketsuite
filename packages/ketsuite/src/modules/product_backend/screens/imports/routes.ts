import { text } from '@ketvietlab/ketjs'
import type { RouteEntry } from '@ketvietlab/ketjs'
import { adminPage } from '../../../backend/screen.ts'
import { exportRoute } from './export.ts'
import { IMPORT_PATH, IMPORT_EXPORT_PATH, IMPORT_READ_FN } from './paths.ts'
import { importsScreen } from './shell.tsx'

export const importRoutes: Record<string, RouteEntry> = {
  [IMPORT_EXPORT_PATH]: exportRoute,
  [IMPORT_PATH]: (ctx) => async (url, req) => {
    if (req.method !== 'GET') return text('GET', { status: 405 })
    if (!(await ctx.allows(IMPORT_READ_FN, url, req))) return text('Forbidden', { status: 403 })
    const create = await ctx.allows('product.importProducts', url, req)
    return adminPage(ctx, url, req, {
      title: 'product_backend.import.title',
      body: (_, frame) => importsScreen(_, frame, url, create),
    })
  },
}
