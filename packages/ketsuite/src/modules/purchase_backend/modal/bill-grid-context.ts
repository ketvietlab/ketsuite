import { json, text, type Route, type ServeContext, type Row } from '@ketvietlab/ketjs'
import { USER_RECORD_LABELS } from '../../user/modal-labels.ts'
export const billGridContext =
  (ctx: ServeContext): Route =>
  async (url, req, params) => {
    if (req.method !== 'GET') return text('GET', { status: 405 })
    if (
      !(await ctx.allows('purchase.applyBillLineGrid', url, req)) ||
      !(await ctx.allows('account.getMove', url, req))
    )
      return text('Forbidden', { status: 403 })
    const record = (await ctx.call('account.getMove', { id: params.id }, url, req)) as Row | null
    if (record?.moveType !== 'in_invoice' || record.state !== 'draft')
      return text('Not found', { status: 404 })
    const match = await ctx.call('purchase.getBillMatch', { id: params.id }, url, req)
    const lang = ctx.localeOf(url, req) === 'en' ? 'en' : 'vi'
    const live = await ctx.live(req)
    return json({
      data: { record, match, lang },
      messages: { ...live.messages?.[lang], ...USER_RECORD_LABELS[lang] },
    })
  }
