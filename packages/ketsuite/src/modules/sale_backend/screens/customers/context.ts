// The page's one read: the customer (or the defaults for a new one), the choices the form
// offers, the credit summary, the recent orders and the open invoices, and the messages the
// page needs. What the viewer may not read stays out; the credit dialog needs `credit`.

import { randomUUID } from 'node:crypto'
import { json, text } from '@ketvietlab/ketjs'
import type { Route, Row, ServeContext } from '@ketvietlab/ketjs'
import { optionalRead } from '../../../backend/optional-read.ts'
import { USER_RECORD_LABELS } from '../../../user/modal-labels.ts'
import { formatMoney } from '../../../../ui/format.ts'
import { paymentTermAccess } from '../order/payment-term-picker.ts'
import { salesOrderPath } from '../order/paths.ts'
import { creditSummary } from './credit-summary.ts'
import { CUSTOMER_CHOICES_FN, CUSTOMER_CREDIT_FN, CUSTOMER_GET_FN, CUSTOMER_SAVE_FN } from './paths.ts'
import { scoped } from './scope.ts'

const day = (value: unknown) => (value ? String(value).slice(0, 10) : '—')

export const customerContext =
  (ctx: ServeContext): Route =>
  async (url, req, params) => {
    if (req.method !== 'GET') return text('GET', { status: 405 })
    const creating = params.id === 'new',
      save = await ctx.allows(CUSTOMER_SAVE_FN, url, req),
      credit = await ctx.allows(CUSTOMER_CREDIT_FN, url, req)
    if (!(await ctx.allows(CUSTOMER_GET_FN, url, req)) || (creating && !save))
      return text('Forbidden', { status: 403 })
    const record = creating
      ? { id: '', kind: 'person', name: '', revision: 0 }
      : ((await ctx.call(CUSTOMER_GET_FN, { id: params.id }, url, req)) as Row | null)
    if (!record) return text('Not found', { status: 404 })
    const lang = ctx.localeOf(url, req) === 'en' ? 'en' : 'vi'
    const _ = ctx.translate(lang)
    const choices = await optionalRead<Row>(ctx, CUSTOMER_CHOICES_FN, {}, url, req, {
      salespeople: [],
      pricelists: [],
      terms: [],
    })
    // A chosen value the reader may no longer pick (an archived pricelist, a former member) still shows.
    const keep = (rows: Row[], id: unknown, name: unknown) =>
      id && !rows.some((row) => row.id === id) ? [...rows, { id, name: name || id }] : rows
    const creditRow = (record.credit as Row | undefined) ?? {}
    const terms = keep(choices.terms as Row[], record.paymentTermId, record.paymentTermId)
    const summary = creditSummary(_, creditRow)
    const manifest = await ctx.live(req)
    const money = (value: unknown, currency: unknown) => formatMoney(_, value, currency)
    return json({
      data: {
        record: { ...record, creditLimit: creditRow.creditLimit ?? '' },
        draftId: randomUUID(),
        save,
        credit,
        lang,
        // Only whoever may change the customer's terms is offered the picker's own reads and creates.
        paymentTerms: credit
          ? await paymentTermAccess(manifest, (fn) => ctx.allows(fn, url, req))
          : { list: false, create: false },
        choices: {
          salespeople: keep(choices.salespeople as Row[], record.salespersonId, record.salespersonName),
          pricelists: keep(choices.pricelists as Row[], record.pricelistId, record.pricelistId),
          terms,
        },
        summary: {
          ...summary,
          paymentTermName: String(
            terms.find((row) => row.id === record.paymentTermId)?.name ?? _('sale_backend.customers.none'),
          ),
        },
        orders: ((record.recentOrders as Row[] | undefined) ?? []).map((row) => ({
          id: row.id,
          name: row.name,
          href: scoped(url, salesOrderPath(row.state, row.id)),
          date: day(row.dateOrder),
          state: _.resolves(`sale_backend.state.${row.state}`)
            ? _(`sale_backend.state.${row.state}`)
            : row.state,
          amount: money(row.amountTotal, row.currency),
        })),
        invoices: ((record.openInvoices as Row[] | undefined) ?? []).map((row) => ({
          id: row.id,
          name: row.name,
          date: day(row.invoiceDate),
          due: day(row.invoiceDateDue),
          state: _.resolves(`sale_backend.customers.paymentState.${row.paymentState}`)
            ? _(`sale_backend.customers.paymentState.${row.paymentState}`)
            : row.paymentState,
          amount: money(row.amountTotal, row.currency),
        })),
      },
      messages: {
        ...Object.fromEntries(
          Object.entries(manifest.messages?.[lang] ?? {}).filter(
            ([key]) =>
              key.startsWith('sale_backend.customers.') ||
              key.startsWith('sale.error.') ||
              key.startsWith('partner.error.') ||
              key.startsWith('sale_backend.paymentTermPicker.') ||
              key.startsWith('backend.relation.') ||
              key.startsWith('backend.validation.'),
          ),
        ),
        ...USER_RECORD_LABELS[lang],
      },
    })
  }
