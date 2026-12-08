import { text } from '@ketvietlab/ketjs'
import type { RouteEntry } from '@ketvietlab/ketjs'
import { adminPage } from '../../../backend/screen.ts'
import { COMBO_PATH, COMBO_READ_FN } from './paths.ts'
import { combosScreen } from './shell.tsx'
export const comboRoutes: Record<string, RouteEntry> = {
  [COMBO_PATH]: (ctx) => async (url, req) => {
    if (req.method !== 'GET') return text('GET', { status: 405 })
    if (!(await ctx.allows(COMBO_READ_FN, url, req))) return text('Forbidden', { status: 403 })
    const create = await ctx.allows('product.saveCombo', url, req)
    return adminPage(ctx, url, req, {
      title: 'product_backend.combo.title',
      body: (_, frame) => combosScreen(_, frame, url, create),
    })
  },
}
