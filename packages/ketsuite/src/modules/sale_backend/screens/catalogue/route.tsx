import { text } from '@ketvietlab/ketjs'
import type { Route, ServeContext } from '@ketvietlab/ketjs'
import { adminPage } from '../../../backend/screen.ts'
import type { AnyRow } from '../../../backend/screen.ts'
import { catalogueQueryOf } from '../../../../ui/client/sale-catalogue-view.tsx'
import type { SaleCatalogueProps } from '../../../../ui/client/sale-catalogue-view.tsx'
import { salesOrderPath } from '../order/paths.ts'
import { catalogueScope } from './query.ts'
import { catalogueScreen } from './shell.tsx'
import { catalogueMessages } from './words.ts'

/**
 * The product catalogue a sale picks from. The page is the frame, title and guide; the islands
 * read `sale.getCatalogue` (filters in the URL, SKUs per page) and save quantities to the order.
 */
export const renderSaleCatalogue =
  (ctx: ServeContext): Route =>
  async (url, req, params) => {
    if (req.method !== 'GET') return text('GET', { status: 405 })
    if (!(await ctx.allows('sale.getCatalogue', url, req))) return text('Forbidden', { status: 403 })
    // Only the order's header, for the title, the menu and the way back; where the viewer cannot read it the title is bare.
    const order = (await ctx.allows('sale.getOrder', url, req))
      ? ((await ctx.call('sale.getOrder', { id: params.id }, url, req)) as AnyRow | null)
      : undefined
    if (order === null) return text('Not found', { status: 404 })
    const lang = ctx.localeOf(url, req) === 'en' ? 'en' : 'vi'
    const _ = ctx.translate(lang)
    // The words of a read in flight or refused are the suite's shared ones, so the module adds no message.
    const labels = {
      ...catalogueMessages[lang],
      loading: _('backend.relation.loading'),
      loadError: _('backend.relation.loadError'),
      missing: _('backend.relation.loadError'),
      denied: _('backend.collection.deniedTitle'),
      retry: _('backend.relation.retry'),
    }
    const scope = catalogueScope(url)
    const state = String(order?.state ?? 'draft')
    const back = new URL(url)
    back.pathname = salesOrderPath(state, params.id)
    back.search = new URLSearchParams(scope).toString()
    const props: SaleCatalogueProps = {
      key: `catalogue:${params.id}:${url.search}`,
      id: params.id!,
      query: catalogueQueryOf(url),
      canEdit: await ctx.allows('sale.setCatalogueQuantity', url, req),
      labels,
      lang,
      action: url.pathname,
      scope,
    }
    return adminPage(ctx, url, req, {
      title: 'sale_backend.catalogue.title',
      active: ['draft', 'sent'].includes(state) ? '/admin/sales/quotations' : '/admin/sales/orders',
      body: (_, frame) =>
        catalogueScreen(_, frame, {
          orderName: order ? String(order.name) : '',
          lang,
          backHref: back.pathname + back.search,
          props,
        }),
    })
  }
