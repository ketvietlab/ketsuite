import { text } from '@ketvietlab/ketjs'
import type { RouteEntry } from '@ketvietlab/ketjs'
import { adminPage } from '../../../backend/screen.ts'
import { teamContext } from './context.ts'
import { TEAM_LIST_FN, TEAM_PATH, TEAM_READ_PATH, TEAM_SAVE_FN, teamContextPath } from './paths.ts'
import { teamRead } from './read.ts'
import { saleTeamsScreen } from './shell.tsx'

export const teamRoutes: Record<string, RouteEntry> = {
  [TEAM_PATH]: (ctx) => async (url, req) => {
    if (req.method !== 'GET') return text('GET', { status: 405 })
    if (!(await ctx.allows(TEAM_LIST_FN, url, req))) return text('Forbidden', { status: 403 })
    const create = await ctx.allows(TEAM_SAVE_FN, url, req)
    return adminPage(ctx, url, req, {
      title: 'sale_backend.team.title',
      body: (_, frame) => saleTeamsScreen(_, frame, url, create),
    })
  },
  [TEAM_READ_PATH]: teamRead,
  [teamContextPath('{id}')]: teamContext,
}
