import { randomUUID } from 'node:crypto'
import { text } from '@ketvietlab/ketjs'
import type { Route, ServeContext } from '@ketvietlab/ketjs'
import { backendPage } from '../../../../ui/index.ts'
import { readForm, seeOther } from '../../../backend/forms.ts'
import { frameOf, optional } from '../../../backend/screen.ts'
import type { AnyRow } from '../../../backend/screen.ts'
import { orderPageScreen } from './shell.tsx'
import { saleRecordBack } from '../../record/routes.ts'
import { crossSite, redirect } from './guard.ts'
import { orderPath } from './href.ts'

const callIfInstalled = async (
  ctx: ServeContext,
  url: URL,
  req: Parameters<Route>[1],
  preferred: string,
  fallback: string,
  input: Record<string, unknown>,
) => ctx.call((await ctx.live(req)).functions[preferred] ? preferred : fallback, input, url, req)
/**
 * A quotation or order is a page (`/admin/sales/quotations/{id}`, `/admin/sales/orders/{id}`,
 * `new` to create). The server renders the RecordPage loading; the record runtime reads
 * `/admin/sales/record/{id}/context` and renders the order (screens/order/page.tsx).
 */
export const orderPage =
  (ctx: ServeContext): Route =>
  async (url, req, params) => {
    const lang = ctx.localeOf(url, req)
    const _ = ctx.translate(lang)
    const creating = params.id === 'new'
    const order = creating
      ? null
      : ((await ctx.call('sale.getOrder', { id: params.id }, url, req)) as AnyRow | null)
    if (!creating && !order) return text('not found', { status: 404 })
    const title = order ? String(order.name) : _('sale_backend.action.create')
    const island = await ctx.joint(url, req, 'sale_backend:order.page', {
      id: params.id,
      title,
      loading: _('backend.relation.loading'),
      back: saleRecordBack(
        url,
        url.pathname.startsWith('/admin/sales/orders/') ? '/admin/sales/orders' : '/admin/sales/quotations',
      ),
      // Saved orders are wide for their lines table, so loading does not shift the page.
      width: creating ? 'default' : 'wide',
    })
    return backendPage(ctx, req, {
      lang,
      title,
      body: orderPageScreen(_, title, island, await frameOf(ctx, url, req), lang === 'en' ? 'en' : 'vi'),
    })
  }
/** GET is the page; POST keeps the form actions of an order for clients without the page's script. */
export const orderDetailRoute = (ctx: ServeContext): Route => {
  const page = orderPage(ctx)
  return async (url, req, params) => {
    if (req.method === 'GET') return page(url, req, params)
    if (req.method !== 'POST') return text('GET or POST', { status: 405 })
    if (crossSite(req)) return text('Forbidden', { status: 403 })
    const form = await readForm(req)
    let result: unknown
    if (form.action === 'add-line')
      result = await ctx.call(
        'sale.addLine',
        {
          id: randomUUID(),
          orderId: params.id,
          productId: form.productId ?? '',
          productUomQty: form.productUomQty || '1',
          productUomId: form.productUomId ?? '',
          ...optional(form, 'priceUnit'),
          ...optional(form, 'discount'),
          ...optional(form, 'taxId'),
        },
        url,
        req,
      )
    else if (form.action === 'remove-line')
      result = await ctx.call('sale.removeLine', { id: form.lineId ?? '' }, url, req)
    else if (form.action === 'reset') result = await ctx.call('sale.resetOrder', { id: params.id }, url, req)
    else if (form.action === 'send')
      result = await ctx.call('sale.sendQuotation', { id: params.id }, url, req)
    else if (form.action === 'confirm')
      result = await callIfInstalled(ctx, url, req, 'loyalty_sale.confirmOrder', 'sale.confirmOrder', {
        id: params.id,
      })
    else if (form.action === 'sync')
      result = await ctx.call('sale.syncDeliveries', { id: params.id }, url, req)
    else if (form.action === 'lock' || form.action === 'unlock')
      result = await ctx.call('sale.lockOrder', { id: params.id, locked: form.action === 'lock' }, url, req)
    else if (form.action === 'cancel')
      result = await callIfInstalled(ctx, url, req, 'loyalty_sale.cancelOrder', 'sale.cancelOrder', {
        id: params.id,
      })
    else if (form.action === 'invoice')
      result = await ctx.call(
        'sale.createInvoice',
        {
          id: randomUUID(),
          orderId: params.id,
          journalId: form.journalId ?? '',
          revenueAccountId: form.revenueAccountId ?? '',
          receivableAccountId: form.receivableAccountId ?? '',
          ...optional(form, 'taxAccountId'),
          ...optional(form, 'invoiceDate'),
        },
        url,
        req,
      )
    else return text('unknown action', { status: 400 })
    if (!(result as AnyRow).ok) return redirect(result, `${url.pathname}${url.search}`)
    const current = (await ctx.call('sale.getOrder', { id: params.id }, url, req)) as AnyRow | null
    return current ? seeOther(orderPath(current, url)) : text('not found', { status: 404 })
  }
}
