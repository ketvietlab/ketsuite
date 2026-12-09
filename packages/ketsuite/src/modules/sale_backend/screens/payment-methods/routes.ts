import { json, text } from '@ketvietlab/ketjs'
import type { Route, Row, ServeContext } from '@ketvietlab/ketjs'
import { adminPage } from '../../../backend/screen.ts'
import { PAYMENT_METHOD_PATH, PAYMENT_METHODS } from './paths.ts'
import { paymentMethodsScreen } from './page.tsx'
import type { PaymentMethodModalData, PaymentMethodRow } from './types.ts'

const str = (value: unknown) => String(value ?? '')

const list =
  (ctx: ServeContext): Route =>
  async (url, req) => {
    if (req.method !== 'GET') return text('GET', { status: 405 })
    if (!(await ctx.allows('sale.listPaymentMethods', url, req))) return text('Forbidden', { status: 403 })
    const edit = await ctx.allows('sale.savePaymentMethod', url, req)
    const rows = (await ctx.call(
      edit ? 'sale.listPaymentMethodSetup' : 'sale.listPaymentMethods',
      {},
      url,
      req,
    )) as PaymentMethodRow[]
    return adminPage(ctx, url, req, {
      title: 'sale_backend.paymentMethod.title',
      body: (_, frame) => paymentMethodsScreen(_, frame, url, rows, edit),
    })
  }

const context =
  (ctx: ServeContext): Route =>
  async (url, req, params) => {
    if (req.method !== 'GET') return text('GET', { status: 405 })
    const edit = await ctx.allows('sale.savePaymentMethod', url, req)
    if (!edit || !(await ctx.allows('sale.listPaymentMethods', url, req)))
      return text('Forbidden', { status: 403 })
    const method = (PAYMENT_METHODS as readonly string[]).includes(params.id!) ? params.id! : null
    const current = method
      ? ((await ctx.call('sale.listPaymentMethodSetup', {}, url, req)) as PaymentMethodRow[]).find(
          (row) => row.id === method,
        )
      : undefined
    if (!method || !current) return text('Not found', { status: 404 })
    const [journals, accounts] = (await Promise.all([
      ctx.call('account.listJournals', {}, url, req),
      ctx.call('account.listAccounts', {}, url, req),
    ])) as [Row[], Row[]]
    const accountName = (id: unknown) => {
      const account = accounts.find((row) => row.id === id)
      return account ? `${str(account.code)} · ${str(account.name)}` : ''
    }
    const lang = ctx.localeOf(url, req) === 'en' ? 'en' : 'vi'
    const data: PaymentMethodModalData = {
      lang,
      record: {
        method,
        journalId: str(current.journalId),
        accountName: str(current.accountName),
        revisionId: str(current.revisionId),
      },
      permissions: { edit },
      choices: {
        journals: journals
          .filter(
            (row) => row.active !== false && ['bank', 'cash'].includes(str(row.type)) && row.defaultAccountId,
          )
          .map((row) => ({
            id: str(row.id),
            label: `${str(row.name)} (${str(row.code)})`,
            accountName: accountName(row.defaultAccountId),
          })),
      },
    }
    const manifest = await ctx.live(req)
    return json({
      data,
      messages: Object.fromEntries(
        Object.entries(manifest.messages?.[lang] ?? {}).filter(
          ([key]) =>
            key.startsWith('sale_backend.paymentMethod.') ||
            key.startsWith('sale.error.paymentMethod.') ||
            key.startsWith('recordModal.') ||
            key.startsWith('backend.validation.'),
        ),
      ),
    })
  }

export const paymentMethodRoutes = {
  [PAYMENT_METHOD_PATH]: list,
  [`${PAYMENT_METHOD_PATH}/{id}/context`]: context,
}
