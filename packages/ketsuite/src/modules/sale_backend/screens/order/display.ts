// The order's header facts as the viewer reads them: dates in the company's time zone, the
// amounts, the shipping policy and the buyer's tax and invoice marks. Server only.

import { formatMoney } from '../../../../ui/format.ts'
import { dateTime } from './read.ts'
import type { OrderRead } from './read.ts'

export const orderDates = (read: OrderRead) => {
  const date = (value: unknown) =>
    value && !Number.isNaN(Date.parse(String(value))) ? dateTime(read, value, { dateStyle: 'medium' }) : '—'
  const deliveryDate = (value: unknown) =>
    /^\d{4}-\d{2}-\d{2}$/.test(String(value))
      ? dateTime({ ...read, timezone: 'UTC' }, value, { dateStyle: 'medium' })
      : date(value)
  return { date, deliveryDate }
}

export const orderDisplay = (read: OrderRead) => {
  const { record, translator } = read
  const { date, deliveryDate } = orderDates(read)
  return {
    dateOrder: date(record.dateOrder),
    datePlanned: date(record.datePlanned),
    validityDate: date(record.validityDate),
    commitmentDate: deliveryDate(record.commitmentDay ?? record.commitmentDate),
    expectedDate: deliveryDate(record.expectedDate),
    shippingPolicy: translator(`sale_backend.shippingPolicy.${record.shippingPolicy ?? 'direct'}`),
    amountTotal: formatMoney(translator, record.amountTotal, record.currency),
    amountUntaxed: formatMoney(translator, record.amountUntaxed, record.currency),
    amountTax: formatMoney(translator, record.amountTax, record.currency),
    // TT99 C22: the products' tax for organisations applies only to a company with a business tax
    // code that takes the invoice in its name; an invoice asked in its name without one says so.
    buyerTax: record.organisationBuyer
      ? translator('sale_backend.order.buyerTax.organisation')
      : record.invoiceToOrganisation
        ? translator('sale_backend.order.buyerTax.noTaxCode')
        : null,
    invoiceTo: translator(
      `sale_backend.order.invoiceTo.${record.invoiceToOrganisation ? 'organisation' : 'person'}`,
    ),
    invoiceStatus: record.invoiceStatus
      ? translator(`sale_backend.invoiceStatus.${record.invoiceStatus}`)
      : '—',
  }
}
