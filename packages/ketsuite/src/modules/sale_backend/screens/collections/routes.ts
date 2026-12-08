import { json, text } from '@ketvietlab/ketjs'
import type { Route, ServeContext } from '@ketvietlab/ketjs'
import { adminPage } from '../../../backend/screen.ts'
import { readForm } from '../../../backend/forms.ts'
import { pageUrlOf } from '../period/read.ts'
import { collectionActionRoute } from './action-route.tsx'
import { COLLECTION_PATH, COLLECTION_READ_PATH } from './paths.ts'
import { collectionProofRoute } from './proof-route.tsx'
import { actionPermissions, collectionsAnswer, linksOf } from './read.ts'
import { collectionsShell } from './shell.tsx'

/** Who may open the workspace: the readers of its queues, as the menu entry says. */
const READ_FN = 'sale.getCollectionWorkspace'

const collectionsPage =
  (ctx: ServeContext): Route =>
  async (url, req) => {
    if (req.method !== 'GET') return text('GET', { status: 405 })
    if (!(await ctx.allows(READ_FN, url, req))) return text('Forbidden', { status: 403 })
    const permissions = await actionPermissions(ctx, url, req)
    return adminPage(ctx, url, req, {
      title: 'sale_backend.collection.title',
      body: (_, frame) => collectionsShell(_, frame, url, linksOf(url, null), permissions),
    })
  }

const collectionsRead =
  (ctx: ServeContext): Route =>
  async (url, req) => {
    if (req.method !== 'POST') return text('POST', { status: 405 })
    if (!(await ctx.allows(READ_FN, url, req))) return text('Forbidden', { status: 403 })
    const input = await readForm(req)
    return json({ ok: true, value: await collectionsAnswer(ctx, url, req, pageUrlOf(url, input.href)) })
  }

export const collectionRoutes = {
  [COLLECTION_PATH]: collectionsPage,
  [COLLECTION_READ_PATH]: collectionsRead,
  [`${COLLECTION_PATH}/{id}/proof`]: collectionProofRoute,
  [`${COLLECTION_PATH}/{action}`]: collectionActionRoute,
}
