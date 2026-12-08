// The modal's one read: the tag (or the defaults of a new one), what the viewer may do
// with it and the words the modal needs.

import { randomUUID } from 'node:crypto'
import { json, text } from '@ketvietlab/ketjs'
import type { Route, Row, ServeContext } from '@ketvietlab/ketjs'
import type { TagModalData } from './types.ts'

const str = (value: unknown) => String(value ?? '')

export const tagContext =
  (ctx: ServeContext): Route =>
  async (url, req, params) => {
    if (req.method !== 'GET') return text('GET', { status: 405 })
    const creating = params.id === 'new'
    const edit = await ctx.allows('sale.saveTag', url, req)
    if (!(await ctx.allows('sale.listTags', url, req)) || (creating && !edit))
      return text('Forbidden', { status: 403 })
    const current = creating
      ? undefined
      : ((await ctx.call('sale.listTags', { ids: [params.id] }, url, req)) as Row[])[0]
    if (!creating && !current) return text('Not found', { status: 404 })
    const lang = ctx.localeOf(url, req) === 'en' ? 'en' : 'vi'
    const active = current?.active !== false
    const data: TagModalData = {
      lang,
      record: {
        id: current ? str(current.id) : randomUUID(),
        name: str(current?.name),
        active,
        revisionId: str(current?.revisionId),
      },
      permissions: { edit: active && edit, lifecycle: await ctx.allows('sale.setTagActive', url, req) },
      usage: { orders: Number(current?.orderCount ?? 0) },
    }
    const manifest = await ctx.live(req)
    return json({
      data,
      messages: Object.fromEntries(
        Object.entries(manifest.messages?.[lang] ?? {}).filter(
          ([key]) =>
            key.startsWith('sale_backend.tag.') ||
            key.startsWith('sale.error.tag.') ||
            key.startsWith('recordModal.') ||
            key.startsWith('backend.validation.'),
        ),
      ),
    })
  }
