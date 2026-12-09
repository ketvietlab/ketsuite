// The customer page's cards: credit and terms, recent orders and open invoices.

import { Button, DataTable, DescriptionList, LinkButton, Notice, Stack, Surface } from 'faifo-design'
import { RecordDialogTrigger } from '../../../../ui/client/record-form.tsx'
import { buyerTaxKindOf } from './fields.tsx'
import { customerText as t } from './page-text.ts'
import type { CustomerContext as Context } from './page-text.ts'

export const creditCard = (c: Context) => (
  <Surface
    title={t(c, 'credit')}
    actions={
      c.data.credit ? (
        <RecordDialogTrigger dialog="credit">
          <Button label={t(c, 'creditEdit')} disabled={c.busy || c.recordChanged} />
        </RecordDialogTrigger>
      ) : undefined
    }
    body={
      <Stack
        items={[
          c.data.summary.over ? (
            <Notice tone="warning" title={t(c, 'overTitle')} message={c.data.summary.overMessage} />
          ) : null,
          <DescriptionList
            items={[
              { id: 'creditLimit', label: t(c, 'creditLimit'), value: c.data.summary.limit },
              { id: 'paymentTerm', label: t(c, 'paymentTerm'), value: c.data.summary.paymentTermName },
              {
                id: 'buyerTaxKind',
                label: t(c, 'buyerTaxKind'),
                value: t(c, 'buyerTax.' + buyerTaxKindOf(c)),
              },
              { id: 'receivable', label: t(c, 'receivable'), value: c.data.summary.receivable },
              { id: 'uninvoiced', label: t(c, 'uninvoiced'), value: c.data.summary.uninvoiced },
              { id: 'exposure', label: t(c, 'exposure'), value: c.data.summary.exposure },
            ]}
          />,
        ]}
      />
    }
  />
)

export const orders = (c: Context) => (
  <Surface
    title={t(c, 'recentOrders')}
    body={
      <DataTable
        rows={c.data.orders}
        id={(row) => String(row.id)}
        label={t(c, 'recentOrders')}
        responsive="scroll"
        emptyTitle={t(c, 'noOrders')}
        emptyMessage=""
        columns={[
          {
            key: 'name',
            label: t(c, 'orderName'),
            cell: (row) => <LinkButton label={String(row.name)} href={String(row.href)} variant="tertiary" />,
          },
          { key: 'date', label: t(c, 'orderDate'), kind: 'date', cell: (row) => String(row.date) },
          { key: 'state', label: t(c, 'orderState'), cell: (row) => String(row.state) },
          {
            key: 'amount',
            label: t(c, 'amount'),
            align: 'end',
            kind: 'currency',
            cell: (row) => String(row.amount),
          },
        ]}
      />
    }
  />
)

export const invoices = (c: Context) => (
  <Surface
    title={t(c, 'openInvoices')}
    body={
      <DataTable
        rows={c.data.invoices}
        id={(row) => String(row.id)}
        label={t(c, 'openInvoices')}
        responsive="scroll"
        emptyTitle={t(c, 'noInvoices')}
        emptyMessage=""
        columns={[
          { key: 'name', label: t(c, 'invoiceName'), cell: (row) => String(row.name) },
          { key: 'date', label: t(c, 'invoiceDate'), kind: 'date', cell: (row) => String(row.date) },
          { key: 'due', label: t(c, 'dueDate'), kind: 'date', cell: (row) => String(row.due) },
          { key: 'state', label: t(c, 'orderState'), cell: (row) => String(row.state) },
          {
            key: 'amount',
            label: t(c, 'amount'),
            align: 'end',
            kind: 'currency',
            cell: (row) => String(row.amount),
          },
        ]}
      />
    }
  />
)
