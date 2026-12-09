import { text } from '@ketvietlab/ketjs'
import type { RouteEntry } from '@ketvietlab/ketjs'
import { adminPage } from '../../../backend/screen.ts'
import { unitCommandRoute } from './command.ts'
import { UNIT_COMMAND_PATH, UNIT_PATH, UNIT_READ_FN } from './paths.ts'
import { unitsScreen } from './shell.tsx'

export const unitRoutes: Record<string, RouteEntry> = {
  [UNIT_PATH]: (ctx) => async (url, req) => {
    if (req.method !== 'GET') return text('GET', { status: 405 })
    if (!(await ctx.allows(UNIT_READ_FN, url, req))) return text('Forbidden', { status: 403 })
    // `live` is the same for every viewer: whether this one may create is their allow-list.
    const create =
      Boolean((await ctx.live(req)).functions['uom.saveUnit']) && (await ctx.allows('uom.saveUnit', url, req))
    return adminPage(ctx, url, req, {
      title: 'product_backend.uom.title',
      body: (_, frame) => unitsScreen(_, frame, url, create),
    })
  },
  [UNIT_COMMAND_PATH]: unitCommandRoute,
}
