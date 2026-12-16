import { text } from '@faifoapp/ketjs'
import type { RouteEntry, Translator } from '@faifoapp/ketjs'
import { ActionGroup, ConfirmDialog, Link, LinkButton, Notice, Text } from 'faifo-design'
import { readForm, seeOther } from '../../../backend/forms.ts'
import { mayCall } from '../../../backend/optional-read.ts'
import { adminPage } from '../../../backend/screen.ts'
import { RecordForm } from '../../../../ui/index.ts'
import type { CustomerInvoice } from '../../../sale/invoice/invoice-read.ts'
import {
  actionsFor,
  electronicInvoiceCommands,
  electronicInvoiceDialog,
  electronicInvoicePanel,
  invoiceCommandError,
} from './einvoice.tsx'
import type { ElectronicInvoice } from './einvoice.tsx'
import { invoiceView } from './view.tsx'
import { iconArrowUpRight } from 'faifo-design/icons'

const sendInvoice = 'sale.sendCustomerInvoice'
const readElectronicInvoice = 'ketviet_einvoice.getIssueDraft'
const labelFor = (_: Translator) => (key: string) => _(`sale_backend.invoice.${key}`)

type Outcome = { ok: true; state: string } | { ok: false; code?: string; errors?: Array<{ code: string }> }

function sendDialog(_: Translator, invoice: CustomerInvoice, action: string, close: string, error?: string) {
  const label = labelFor(_)
  const id = 'sale-invoice-send-form'
  return ConfirmDialog({
    id: 'sale-invoice-send',
    title: label('send'),
    message: label('sendPrompt'),
    closeHref: close,
    closeLabel: label('close'),
    confirmLabel: label('send'),
    confirmForm: id,
    confirmDisabled: !invoice.buyer.email,
    details: (
      <>
        <Text>{invoice.buyer.email || label('sendEmailMissing')}</Text>
        <RecordForm
          id={id}
          action={action}
          submit={label('send')}
          submitVariant="primary"
          submitPlacement="external"
          inPlace={{ unknownResult: label('unknownResult') }}
          errors={error ? [error] : []}
          errorTitle={label('commandFailed')}
          hidden={{ invoiceRevision: String(invoice.revision) }}
          fields={[]}
        />
      </>
    ),
  })
}

export const invoiceRoute: RouteEntry =
  (ctx) =>
  async (url, req, { id }) => {
    if (req.method !== 'GET' && req.method !== 'POST') return text('Method not allowed', { status: 405 })
    const live = await ctx.live(req)
    const allowed = mayCall(ctx, live, url, req)
    if (!(await allowed('sale.getCustomerInvoice'))) return text('Forbidden', { status: 403 })
    const invoice = (await ctx.call('sale.getCustomerInvoice', { id }, url, req)) as CustomerInvoice | null
    if (!invoice) return text('Invoice not found', { status: 404 })

    const [accounting, print, send, electronicRead, draft, issue] = await Promise.all([
      allowed('account.getMove'),
      allowed('sale.getCustomerInvoiceReport'),
      allowed(sendInvoice),
      allowed(readElectronicInvoice),
      allowed(electronicInvoiceCommands.draft),
      allowed(electronicInvoiceCommands.issue),
    ])
    const electronic =
      electronicRead && invoice.state === 'posted'
        ? ((await ctx.call(readElectronicInvoice, { moveId: invoice.id }, url, req)) as ElectronicInvoice)
        : null
    const available = actionsFor(electronic)
    const command = url.searchParams.get('dialog')
    const payments = url.searchParams.get('section') === 'payments'
    const withScope = (path: string, values: Record<string, string> = {}) => {
      const query = new URLSearchParams()
      for (const key of ['lang', 'company', 'branch']) {
        const value = url.searchParams.get(key)
        if (value) query.set(key, value)
      }
      for (const [key, value] of Object.entries(values)) query.set(key, value)
      return query.size ? `${path}?${query}` : path
    }
    const invoiceHref = (values: Record<string, string> = {}) =>
      withScope(url.pathname, { ...(payments ? { section: 'payments' } : {}), ...values })
    const dialogHref = (dialog: 'send' | 'draft' | 'issue') => invoiceHref({ dialog })
    const close = invoiceHref()
    const canSend = send && Boolean(live.models['mail_transport.Template']) && invoice.state === 'posted'
    const confirmed = command === 'draft' && draft ? 'draft' : command === 'issue' && issue ? 'issue' : null
    const showSend = command === 'send' && canSend
    const _ = ctx.translate(ctx.localeOf(url, req))
    const label = labelFor(_)
    let error: string | undefined

    if (req.method === 'POST') {
      if (!confirmed && !showSend) return text('Forbidden', { status: 403 })
      const form = await readForm(req)
      if (form.invoiceRevision !== String(invoice.revision)) error = label('revisionChanged')
      else if (confirmed === 'issue' && form.ack !== '1') error = label('ackRequired')
      else if (
        confirmed &&
        (!electronic?.ok || !available[confirmed] || form.revision !== String(electronic.revision))
      )
        error = label('revisionChanged')
      else {
        const outcome = showSend
          ? ((await ctx.call(
              sendInvoice,
              { id: invoice.id, revision: invoice.revision, locale: _.locale },
              url,
              req,
            )) as Outcome)
          : ((await ctx.call(
              electronicInvoiceCommands[confirmed!],
              {
                moveId: invoice.id,
                revision: Number(form.revision),
                ...(confirmed === 'issue' ? { adjustment: 'original' } : {}),
              },
              url,
              req,
            )) as Outcome)
        if (outcome.ok) {
          const result = showSend
            ? outcome.state === 'sent'
              ? 'sent'
              : ['failed', 'cancelled'].includes(outcome.state)
                ? 'sendFailed'
                : 'sendQueued'
            : confirmed === 'draft'
              ? 'draftQueued'
              : 'issueQueued'
          return seeOther(invoiceHref({ result }))
        }
        error = showSend
          ? label(outcome.code ?? 'commandFailed')
          : invoiceCommandError(_, outcome.errors?.[0]?.code ?? '')
      }
    }
    const result = url.searchParams.get('result')
    const notice =
      result && ['sendQueued', 'sent', 'sendFailed', 'draftQueued', 'issueQueued'].includes(result) ? (
        <Notice
          tone={result === 'sendFailed' ? 'danger' : 'info'}
          title={label('actionOutcome')}
          message={label(result)}
        />
      ) : error && !showSend && (!confirmed || !electronic?.ok || !available[confirmed]) ? (
        <Notice tone="danger" title={label('commandFailed')} message={error} />
      ) : null
    const encodedId = encodeURIComponent(invoice.id)
    const canPrint = print && Boolean(live.reports['sale.customerInvoice'])
    return adminPage(ctx, url, req, {
      title: invoice.name,
      translate: false,
      active: '/admin/sales/orders',
      status: error ? 422 : undefined,
      body: (_, frame) =>
        invoiceView(_, frame, invoice, {
          payments,
          href: (section) => withScope(url.pathname, { section }),
          orderHref: (orderId) => withScope(`/admin/sales/orders/${encodeURIComponent(orderId)}`),
          actions: ActionGroup({
            actions: [
              canSend ? (
                <LinkButton label={label('send')} href={dialogHref('send')} icon={iconArrowUpRight} />
              ) : null,
              canPrint ? (
                <Link
                  label={label('print')}
                  target="_blank"
                  href={withScope(`/reports/sale.customerInvoice/${encodedId}`)}
                />
              ) : null,
              accounting && live.routes['/admin/accounting/customer-invoices/{id}'] ? (
                <LinkButton
                  label={label('accounting')}
                  href={withScope(`/admin/accounting/customer-invoices/${encodedId}`)}
                  variant="tertiary"
                />
              ) : null,
            ].filter(Boolean),
          }),
          aside: live.functions[readElectronicInvoice]
            ? electronicInvoicePanel(_, electronic, { draft, issue }, dialogHref)
            : null,
          notice,
          dialog: showSend
            ? sendDialog(_, invoice, dialogHref('send'), close, error)
            : confirmed && electronic?.ok && available[confirmed]
              ? electronicInvoiceDialog(_, invoice, electronic, {
                  command: confirmed,
                  action: dialogHref(confirmed),
                  close,
                  operator: frame.viewer?.name ?? '',
                  error,
                })
              : null,
        }),
    })
  }
