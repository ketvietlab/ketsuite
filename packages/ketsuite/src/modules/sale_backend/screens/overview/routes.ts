import { json, text } from '@ketvietlab/ketjs'
import type { Route, ServeContext } from '@ketvietlab/ketjs'
import { adminPage } from '../../../backend/screen.ts'
import { readForm } from '../../../backend/forms.ts'
import { orderPageHref } from '../order/href.ts'
import { pageUrlOf } from '../period/read.ts'
import { overviewAnswer } from './read.ts'
import { overviewShell } from './shell.tsx'

/** Who may open the overview: the readers of orders, as the menu entry says. */
const READ_FN = 'sale.listOrders'

export const overviewPage =
  (ctx: ServeContext): Route =>
  async (url, req) => {
    if (req.method !== 'GET') return text('GET', { status: 405 })
    if (!(await ctx.allows(READ_FN, url, req))) return text('Forbidden', { status: 403 })
    const createHref = (await ctx.allows('sale.createOrder', url, req)) ? orderPageHref(url, null) : null
    return adminPage(ctx, url, req, {
      title: 'sale_backend.dashboard.title',
      body: (_, frame) => overviewShell(_, frame, url, createHref),
    })
  }

export const overviewRead =
  (ctx: ServeContext): Route =>
  async (url, req) => {
    if (req.method !== 'POST') return text('POST', { status: 405 })
    if (!(await ctx.allows(READ_FN, url, req))) return text('Forbidden', { status: 403 })
    const input = await readForm(req)
    return json({ ok: true, value: await overviewAnswer(ctx, url, req, pageUrlOf(url, input.href)) })
  }
