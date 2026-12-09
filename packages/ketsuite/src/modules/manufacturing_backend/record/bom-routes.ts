import { text } from '@ketvietlab/ketjs'
import type { Route, ServeContext } from '@ketvietlab/ketjs'
import { html, renderIsland, trustedMarkup } from '@ketvietlab/ketjs-view'
import { defineRecordPageIsland, RECORD_NEW_ID } from '../../../ui/record-islands.tsx'
import type { RecordPageIslandProps } from '../../../ui/record-islands.tsx'
import { adminPage, inLocale } from '../../backend/screen.ts'
import { bomPageScreen } from './bom-help.tsx'

export const bomPageIsland = defineRecordPageIsland({
  kind: 'manufacturing.bom',
  client: 'bom-page.mjs',
  export: 'bomPage',
})

/** The reader who may not save a BOM has no create page: `new` is a 403 for them, not an empty form. */
const bomPage =
  (ctx: ServeContext): Route =>
  async (url, req, params) => {
    if (req.method !== 'GET') return text('GET', { status: 405 })
    const creating = params.id === RECORD_NEW_ID
    if (!(await ctx.allows(creating ? 'manufacturing.saveBom' : 'manufacturing.getBom', url, req)))
      return text('Forbidden', { status: 403 })
    return adminPage(ctx, url, req, {
      title: 'manufacturing_backend.boms.title',
      active: '/admin/manufacturing/boms',
      body: (_, frame) =>
        bomPageScreen(
          _,
          frame,
          html`${trustedMarkup(
            renderIsland(
              'manufacturing.bom-page',
              (props) => bomPageIsland.view!(props as unknown as RecordPageIslandProps),
              {
                id: params.id,
                title: _('manufacturing_backend.boms.title'),
                loading: _('backend.relation.loading'),
                back: inLocale(url, '/admin/manufacturing/boms'),
                width: 'wide',
                dialog: url.searchParams.get('dialog'),
              },
            ),
          )}`,
        ),
    })
  }

export const bomPageRoute = bomPage

/** `/admin/manufacturing/boms/new`: the BOM page in create mode. */
export const bomNewRoute =
  (ctx: ServeContext): Route =>
  (url, req) =>
    bomPage(ctx)(url, req, { id: RECORD_NEW_ID })
