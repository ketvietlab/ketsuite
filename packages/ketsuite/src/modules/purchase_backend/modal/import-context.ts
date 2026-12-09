import { json, text } from '@ketvietlab/ketjs'
import type { Route, ServeContext } from '@ketvietlab/ketjs'
import { USER_RECORD_LABELS } from '../../user/modal-labels.ts'
export const supplierImportContext =
  (ctx: ServeContext): Route =>
  async (url, req) => {
    if (req.method !== 'GET') return text('GET', { status: 405 })
    if (
      !(await ctx.allows('purchase.saveSupplierInfo', url, req)) ||
      !(await ctx.allows('purchase.importSupplierInfo', url, req))
    )
      return text('Forbidden', { status: 403 })
    const lang = ctx.localeOf(url, req) === 'en' ? 'en' : 'vi'
    const manifest = await ctx.live(req)
    return json({
      data: { lang },
      messages: {
        ...Object.fromEntries(
          Object.entries(manifest.messages?.[lang] ?? {}).filter(([key]) =>
            key.startsWith('purchase.import.'),
          ),
        ),
        ...USER_RECORD_LABELS[lang],
      },
    })
  }
