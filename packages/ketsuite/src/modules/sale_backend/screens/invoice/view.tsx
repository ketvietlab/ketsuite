import type { Translator } from '@ketvietlab/ketjs'
import type { JSXChild } from '@ketvietlab/ketjs-view'
import { DescriptionList, EmptyState, Link, RecordPage, Surface } from 'faifo-design'
import { badge, dataTable, formatMoney, formatNumber, shell, stack, Tabs } from '../../../../ui/index.ts'
import type { Frame } from '../../../../ui/index.ts'
import type { CustomerInvoice } from '../../../sale/invoice/invoice-read.ts'

export const invoiceView = (
  _: Translator,
  frame: Frame,
  invoice: CustomerInvoice,
  options: {
    payments: boolean
    href: (section: 'lines' | 'payments') => string
    orderHref: (id: string) => string
    actions?: JSXChild
    aside?: JSXChild
    notice?: JSXChild
    dialog?: JSXChild
  },
) => {
  const label = (name: string) => _(`sale_backend.invoice.${name}`)
  const money = (value: string) => formatMoney(_, value, invoice.currency)
  const lines = invoice.lines.length
    ? dataTable(_, {
        rows: invoice.lines,
        id: (row) => row.id,
        columns: [
          { key: 'name', label: label('name'), cell: (row) => row.name, priority: 'primary' },
          {
            key: 'quantity',
            label: label('quantity'),
            kind: 'number',
            align: 'end',
            cell: (row) => [formatNumber(_.locale, Number(row.quantity)), row.unit].filter(Boolean).join(' '),
          },
          {
            key: 'price',
            label: label('price'),
            kind: 'currency',
            align: 'end',
            cell: (row) => money(row.price),
          },
          { key: 'taxes', label: label('tax'), cell: (row) => row.taxes || '—' },
          {
            key: 'amount',
            label: label('amount'),
            kind: 'currency',
            align: 'end',
            cell: (row) => money(row.amount),
          },
        ],
      })
    : EmptyState({ title: label('emptyLines'), message: label('emptyLinesHint') })
  const payments = invoice.payments.length
    ? dataTable(_, {
        rows: invoice.payments,
        id: (row) => row.id,
        columns: [
          { key: 'name', label: label('paymentName'), cell: (row) => row.name, priority: 'primary' },
          {
            key: 'method',
            label: label('method'),
            cell: (row) => {
              const key = `sale_backend.orderPayments.${row.method}`
              return row.method && _.resolves(key) ? _(key) : label('settlement')
            },
          },
          {
            key: 'amount',
            label: label('applied'),
            kind: 'currency',
            align: 'end',
            cell: (row) => money(row.amount),
          },
          { key: 'date', label: label('paymentDate'), kind: 'date', cell: (row) => row.date },
        ],
      })
    : EmptyState({ title: label('emptyPayments'), message: label('emptyPaymentsHint') })
  const total = (id: string, value: string) => ({ id, label: label(id), value: money(value) })
  const totals = Surface({
    title: label('total'),
    body: DescriptionList({
      columns: 'auto',
      items: [
        total('untaxed', invoice.untaxed),
        total('tax', invoice.tax),
        total('total', invoice.total),
        total('paid', invoice.paid),
        total('due', invoice.due),
      ],
    }),
  })
  return shell(
    _,
    invoice.name,
    <>
      {RecordPage({
        title: invoice.name,
        width: 'wide',
        status: (
          <>
            {badge(label(`state.${invoice.state}`), invoice.state === 'posted' ? 'info' : 'neutral')}
            {badge(
              label(`payment.${invoice.paymentState}`),
              invoice.paymentState === 'paid' ? 'positive' : 'neutral',
            )}
          </>
        ),
        meta: DescriptionList({
          layout: 'strip',
          items: [
            { id: 'customer', label: label('customer'), value: invoice.buyer.name || '—' },
            {
              id: 'order',
              label: label('order'),
              value: stack(
                invoice.orders.map((order) => <Link href={options.orderHref(order.id)} label={order.name} />),
              ),
            },
            { id: 'date', label: label('date'), value: invoice.date },
            { id: 'dueDate', label: label('dueDate'), value: invoice.dueDate ?? '—' },
          ],
        }),
        actions: options.actions,
        navigation: (
          <Tabs
            label={label('sections')}
            items={[
              { id: 'lines', label: label('lines'), href: options.href('lines'), active: !options.payments },
              {
                id: 'payments',
                label: label('payments'),
                href: options.href('payments'),
                active: options.payments,
                count: invoice.payments.length,
              },
            ]}
          />
        ),
        body: stack([options.notice, options.payments ? payments : lines, totals]),
        aside: options.aside,
        asideWhenStacked: 'after',
      })}
      {options.dialog}
    </>,
    { ...frame, topbar: false },
  )
}
