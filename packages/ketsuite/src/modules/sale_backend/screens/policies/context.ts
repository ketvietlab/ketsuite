// The modal's one read: the product's invoicing policy, what the viewer may do with it and
// the words the modal needs.

import { json, text } from '@ketvietlab/ketjs'
import type { Route, Row, ServeContext } from '@ketvietlab/ketjs'
import { POLICY_SETTINGS } from './paths.ts'
import type { PolicyModalData, PolicySetting } from './types.ts'

const str = (value: unknown) => String(value ?? '')
const setting = (value: unknown): PolicySetting =>
  POLICY_SETTINGS.includes(value as never) ? (value as PolicySetting) : 'default'

export const policyContext =
  (ctx: ServeContext): Route =>
  async (url, req, params) => {
    if (req.method !== 'GET') return text('GET', { status: 405 })
    if (!(await ctx.allows('sale.listInvoicePolicies', url, req))) return text('Forbidden', { status: 403 })
    const current = ((await ctx.call('sale.listInvoicePolicies', { ids: [params.id] }, url, req)) as Row[])[0]
    if (!current) return text('Not found', { status: 404 })
    const config = (await ctx.call('sale.getConfiguration', {}, url, req)) as Row
    const lang = ctx.localeOf(url, req) === 'en' ? 'en' : 'vi'
    const data: PolicyModalData = {
      lang,
      record: {
        id: str(current.id),
        name: str(current.name),
        defaultCode: str(current.defaultCode),
        categoryName: str(current.categoryName),
        type: str(current.type),
        invoicePolicy: str(current.invoicePolicy),
        setting: setting(current.setting),
        revisionId: str(current.revisionId),
      },
      goodsDefault: config.goodsInvoicePolicy === 'delivery' ? 'delivery' : 'order',
      permissions: { edit: await ctx.allows('sale.setInvoicePolicy', url, req) },
    }
    const manifest = await ctx.live(req)
    return json({
      data,
      messages: Object.fromEntries(
        Object.entries(manifest.messages?.[lang] ?? {}).filter(
          ([key]) =>
            key.startsWith('sale_backend.policy.') ||
            key.startsWith('sale.error.invoicePolicy.') ||
            key.startsWith('recordModal.') ||
            key.startsWith('backend.validation.'),
        ),
      ),
    })
  }
