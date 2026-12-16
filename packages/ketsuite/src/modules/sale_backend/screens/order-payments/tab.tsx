import {
  ActionGroup,
  Badge,
  Button,
  CardGrid,
  DataTable,
  LinkButton,
  Metric,
  Notice,
  Stack,
} from 'faifo-design'
import { RecordDialogTrigger } from '../../../../ui/client/record-form.tsx'
import type { Context } from '../order/shared.tsx'
import { canCollectPayment, canRequestRefund, label, methodLabel } from './dialogs.tsx'
import { paymentDay, paymentMoney } from './display.ts'
import type { PaymentRow } from './types.ts'
import { iconCheck, iconPlus, iconUndo2, iconX } from 'faifo-design/icons'

const trigger = (
  c: Context,
  dialog: string,
  text: string,
  icon: Parameters<typeof Button>[0]['icon'],
  primary = false,
  id?: string,
) => (
  <RecordDialogTrigger dialog={dialog} id={id}>
    <Button
      label={label(c, text)}
      icon={icon}
      variant={primary ? 'primary' : 'secondary'}
      disabled={c.busy}
      size={id ? 'compact' : undefined}
    />
  </RecordDialogTrigger>
)

export function paymentActions(c: Context) {
  return [
    canCollectPayment(c) ? trigger(c, 'collectPayment', 'collect', iconPlus, true) : null,
    canRequestRefund(c) ? trigger(c, 'requestRefund', 'refund', iconUndo2) : null,
  ]
}

const tone = {
  requested: 'warning',
  recorded: 'info',
  reconciled: 'positive',
  cancelled: 'danger',
  legacy: 'neutral',
} as const

function rowActions(c: Context, row: PaymentRow) {
  const pending = row.state === 'requested'
  return (
    <ActionGroup
      actions={[
        pending && !row.own && c.data.permissions.approveOrderRefund
          ? trigger(c, 'approveRefund', 'approve', iconCheck, true, row.id)
          : null,
        (pending || row.state === 'recorded') && row.own && c.data.permissions.cancelOrderPayment
          ? trigger(c, 'cancelPayment', 'cancel', iconX, false, row.id)
          : null,
      ]}
    />
  )
}

export function paymentsTab(c: Context) {
  if (c.data.orderPaymentsError)
    return (
      <Notice
        tone="warning"
        title={label(c, 'unavailable')}
        message=""
        actions={<LinkButton href={c.href(c.tab)} label={label(c, 'retry')} />}
      />
    )
  const payments = c.data.orderPayments
  if (!payments) return null
  const money = (amount: unknown) => paymentMoney(c.data.lang, amount, payments.currency)
  return (
    <Stack
      items={[
        <CardGrid
          items={['total', 'received', 'applied', 'unapplied'] as const}
          id={(key) => key}
          card={(key) => <Metric label={label(c, key)} value={money(payments[key])} />}
        />,
        <DataTable
          title={label(c, 'rows')}
          rows={payments.items}
          id={(row) => row.id}
          responsive="stack"
          emptyTitle={label(c, 'empty')}
          emptyMessage={label(c, 'emptyHint')}
          columns={[
            { key: 'id', label: label(c, 'id'), kind: 'identifier', cell: (row) => row.name },
            {
              key: 'kind',
              label: label(c, 'kind'),
              cell: (row) => (
                <ActionGroup
                  actions={[
                    label(c, row.kind),
                    row.state === 'requested' ? (
                      <Badge label={label(c, 'pending')} tone="warning" size="small" />
                    ) : null,
                  ]}
                />
              ),
            },
            { key: 'method', label: label(c, 'method'), cell: (row) => methodLabel(c, row.method) },
            {
              key: 'amount',
              label: label(c, 'amount'),
              kind: 'currency',
              align: 'end',
              cell: (row) => money(row.amount),
            },
            {
              key: 'date',
              label: label(c, 'date'),
              kind: 'date',
              cell: (row) => paymentDay(c.data.lang, row.date),
            },
            { key: 'actor', label: label(c, 'actor'), cell: (row) => row.actor ?? '—' },
            { key: 'reference', label: label(c, 'reference'), cell: (row) => row.reference ?? '—' },
            {
              key: 'state',
              label: label(c, 'status'),
              kind: 'status',
              cell: (row) => (
                <Stack
                  items={[
                    <Badge label={label(c, row.state)} tone={tone[row.state]} />,
                    row.cancelReason ? `${label(c, 'reason')} · ${row.cancelReason}` : null,
                  ]}
                />
              ),
            },
            {
              key: 'actions',
              label: label(c, 'actions'),
              kind: 'actions',
              cell: (row) => rowActions(c, row),
            },
          ]}
        />,
      ]}
    />
  )
}
