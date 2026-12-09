import { text } from '@ketvietlab/ketjs'
import type { Route, RouteEntry, ServeContext } from '@ketvietlab/ketjs'
import { backendPage } from '../../../../ui/index.ts'
import { RECORD_NEW_ID } from '../../../../ui/record-islands.tsx'
import { serveAttachment } from '../../../storage/routes.ts'
import type { Attachment } from '../../../storage/routes.ts'
import { frameOf } from '../../../backend/screen.ts'
import { productBackHref } from '../../navigation.ts'
import { templatePageScreen } from '../page-shell.tsx'
import { productWorkspaceContext } from './context.ts'

const productTabOf = (url: URL): string => url.searchParams.get('tab') || 'general'

// A template's record page, its context read and its pictures.
export const templateRoutes: Record<string, RouteEntry> = {
  // A product's image, for whoever may see product images (ui/client/product-image.ts).
  // Anything else, and any file no product image links, is not found: the same answer
  // for a refusal as for a miss, so the route says nothing about other files.
  '/admin/product/images/{id}':
    (ctx: ServeContext): Route =>
    async (url, req, params) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return text('GET or HEAD', { status: 405 })
      if (!(await ctx.allows('product_media.getMediaAttachment', url, req)))
        return text('not found', { status: 404 })
      const { attachment } = (await ctx.call(
        'product_media.getMediaAttachment',
        { attachmentId: params.id },
        url,
        req,
      )) as { attachment: Attachment | null }
      if (!attachment) return text('not found', { status: 404 })
      return serveAttachment(ctx, url, req, attachment)
    },
  '/admin/product/templates/{id}/context': productWorkspaceContext,
  '/admin/product/templates/{id}':
    (ctx: ServeContext): Route =>
    async (url, req, params) => {
      // The template's record page, rendered client side (`product.template-page`). Its pictures are
      // the General tab's picture grid; a `?tab=media` link from the earlier server page opens General.
      if (req.method !== 'GET') return text('GET', { status: 405 })
      const askedTab = productTabOf(url)
      const lang = ctx.localeOf(url, req)
      const _ = ctx.translate(lang)
      const creating = params.id === RECORD_NEW_ID
      const found = creating
        ? null
        : ((await ctx.call('product.getTemplate', { id: params.id }, url, req)) as { name: string } | null)
      if (!creating && !found) return text('Product not found', { status: 404 })
      const title = found ? found.name : _('product_backend.create.title')
      const island = await ctx.joint(url, req, 'product_backend:template.page', {
        id: params.id,
        sourceId: creating ? (url.searchParams.get('duplicate') ?? '') : '',
        tab: askedTab === 'variants' && !creating ? 'variants' : 'general',
        title,
        loading: _('backend.relation.loading'),
        back: productBackHref(url),
        // The page is wide new or saved (`size: 'large'`), so loading does not shift it.
        width: 'wide',
      })
      return backendPage(ctx, req, {
        lang,
        title,
        body: templatePageScreen(_, title, island, await frameOf(ctx, url, req), lang === 'en' ? 'en' : 'vi'),
      })
    },
}
