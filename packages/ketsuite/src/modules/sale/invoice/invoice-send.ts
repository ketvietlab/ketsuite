import { createHash } from 'node:crypto'
import { defineFn } from '@ketvietlab/ketjs'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { formatMoney } from '../../../ui/format.ts'
import { queueTemplate, templateKeys } from '../../mail_transport/index.ts'
import { recipientFits } from '../order/quotation-send.ts'
import { ours } from '../shared/scope.ts'
import { customerInvoiceReadEffects, readCustomerInvoice } from './invoice-read.ts'

const unavailable = (code: string) => ({ ok: false as const, code })

async function sendCustomerInvoiceHandler(ctx: Ctx, args: Row) {
  return ctx.tx(async (tx) => {
    if (!tx.manifest.models['mail_transport.Template']) return unavailable('sendTemplateMissing')
    const invoice = await readCustomerInvoice(tx, args.id)
    if (invoice?.state !== 'posted') return unavailable('sendPostedOnly')
    if (invoice.revision !== args.revision) return unavailable('revisionChanged')
    const recipient = invoice.buyer.email.trim()
    if (!recipientFits('email', recipient) || recipient.length > 254) return unavailable('sendEmailMissing')
    const [template] = await ours(tx, 'mail_transport.Template', {
      name: 'sale.customer-invoice',
      active: true,
    })
    if (!template || !templateKeys(String(template.textTemplate)).includes('invoiceText'))
      return unavailable('sendTemplateMissing')

    const locale = args.locale === 'en' ? 'en' : 'vi'
    const money = (value: string) => formatMoney({ locale }, value, invoice.currency)
    const label =
      locale === 'vi'
        ? {
            invoice: 'Hoá đơn',
            buyer: 'Khách hàng',
            date: 'Ngày',
            total: 'Tổng cộng',
            tax: 'Thuế',
            due: 'Còn phải thu',
          }
        : {
            invoice: 'Invoice',
            buyer: 'Customer',
            date: 'Date',
            total: 'Total',
            tax: 'Tax',
            due: 'Amount due',
          }
    const invoiceText = [
      `${label.invoice} ${invoice.name}`,
      `${label.buyer}: ${invoice.buyer.name}`,
      `${label.date}: ${invoice.date}`,
      '',
      ...invoice.lines.map((line) => `${line.name} × ${line.quantity} ${line.unit} · ${money(line.amount)}`),
      '',
      `${label.tax}: ${money(invoice.tax)}`,
      `${label.total}: ${money(invoice.total)}`,
      `${label.due}: ${money(invoice.due)}`,
    ].join('\n')
    const key = createHash('sha256')
      .update(JSON.stringify([tx.scope.company, invoice.id, invoice.revision, recipient]))
      .digest('hex')
    const delivery = await queueTemplate(tx, {
      id: `sale-invoice:${key}`,
      templateId: String(template.id),
      context: { invoiceName: invoice.name, customerName: invoice.buyer.name, invoiceText },
      to: [{ address: recipient, name: invoice.buyer.name }],
    })
    return { ok: true as const, state: String(delivery.state) }
  })
}

export const sendCustomerInvoice = defineFn({
  input: { id: 'id', revision: 'int', locale: 'text?' },
  idempotent: true,
  effects: [
    ...customerInvoiceReadEffects,
    'read:mail_transport.Template',
    'read:mail_transport.Delivery',
    'write:mail_transport.Delivery',
    'enqueue:mail_transport.deliver',
  ],
  handler: sendCustomerInvoiceHandler,
})
