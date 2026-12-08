import { text } from '@ketvietlab/ketjs'
import type { RouteEntry } from '@ketvietlab/ketjs'
import { adminPage } from '../../../backend/screen.ts'
import { catalogueSearchScreen } from './shell.tsx'
import { SEARCH_PATH, SEARCH_READ_FN } from './paths.ts'
export const searchRoutes: Record<string, RouteEntry> = {
  [SEARCH_PATH]: (ctx) => async (url, req) => {
    if (req.method !== 'GET') return text('GET', { status: 405 })
    if (!(await ctx.allows(SEARCH_READ_FN, url, req))) return text('Forbidden', { status: 403 })
    return adminPage(ctx, url, req, {
      title: 'product_backend.search.title',
      body: (_, frame) => catalogueSearchScreen(_, frame, url),
    })
  },
}
