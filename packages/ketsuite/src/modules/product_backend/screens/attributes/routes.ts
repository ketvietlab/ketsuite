import { randomUUID } from 'node:crypto'
import { text } from '@ketvietlab/ketjs'
import type { Route, RouteEntry, ServeContext } from '@ketvietlab/ketjs'
import { readForm, seeOther } from '../../../backend/forms.ts'
import { adminPage, inLocale } from '../../../backend/screen.ts'
import { refusePost } from '../../route-support.ts'
import { ATTRIBUTE_PATH, ATTRIBUTE_READ_FN } from './paths.ts'
import { attributesScreen } from './shell.tsx'
export const attributeRoutes: Record<string, RouteEntry> = {
  [ATTRIBUTE_PATH]: (ctx) => async (url, req) => {
    if (req.method !== 'GET') return text('GET', { status: 405 })
    if (!(await ctx.allows(ATTRIBUTE_READ_FN, url, req))) return text('Forbidden', { status: 403 })
    // `live` is the same for every viewer: whether this one may create is their allow-list.
    const create =
      Boolean((await ctx.live(req)).functions['product.saveAttributeDraft']) &&
      (await ctx.allows('product.saveAttributeDraft', url, req))
    return adminPage(ctx, url, req, {
      title: 'product_backend.attributes.title',
      body: (_, frame) => attributesScreen(_, frame, url, create),
    })
  },
  '/admin/product/attributes/{id}/values':
    (ctx: ServeContext): Route =>
    async (url, req, params) => {
      const denied = refusePost(req)
      if (denied) return denied
      const form = await readForm(req)
      const name = form.name?.trim()
      if (!name) return seeOther(inLocale(url, '/admin/product/attributes?invalid=1'))
      const result = await ctx.call(
        'product.saveAttributeValue',
        {
          id: randomUUID(),
          attributeId: params.id,
          name,
          sequence: Number(form.sequence || 10),
        },
        url,
        req,
      )
      return (result as { ok?: boolean }).ok
        ? seeOther(inLocale(url, '/admin/product/attributes'))
        : seeOther(inLocale(url, '/admin/product/attributes?invalid=1'))
    },
}
