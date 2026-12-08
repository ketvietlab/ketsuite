// The addresses and the record kind of the sales teams group, in one place.

export const TEAM_PATH = '/admin/sales/teams'
/** The paged read behind the list; the page and the browser both read it. */
export const TEAM_READ_PATH = `${TEAM_PATH}/read`
/** The record modal's one read: the route is `${TEAM_PATH}/{id}/context`, `new` when creating. */
export const teamContextPath = (id: string) => `${TEAM_PATH}/${id}/context`
export const TEAM_KIND = 'sale.team'
/** The function that decides who may open the list; the viewer sees the group only with it. */
export const TEAM_LIST_FN = 'sale.listTeams'
export const TEAM_SAVE_FN = 'sale.saveTeam'
