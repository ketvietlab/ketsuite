import { defineRecordModalIsland } from '../../../../ui/record-islands.tsx'
import type { SaleGroup } from '../../group.ts'
import { saleTeamIslands } from './islands.ts'
import { TEAM_KIND, TEAM_LIST_FN, TEAM_PATH, TEAM_SAVE_FN } from './paths.ts'
import { teamRoutes } from './routes.ts'
import { teamMessages } from './words.ts'

export const teamsGroup: SaleGroup = {
  islands: {
    ...saleTeamIslands,
    'sale.team-modal': defineRecordModalIsland({
      kind: TEAM_KIND,
      client: 'sale-team-modal.mjs',
      export: 'saleTeamModal',
    }),
  },
  menus: {
    // ...and so are sales teams (D16).
    'sale.teams': {
      parent: 'admin.sale',
      label: 'team.title',
      path: TEAM_PATH,
      needs: TEAM_LIST_FN,
      for: [TEAM_SAVE_FN],
      sequence: 2004,
    },
  },
  routes: teamRoutes,
  fills: { 'backend:runtime': `{% island "sale.team-modal" %}` },
  messages: teamMessages,
}
