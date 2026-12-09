import { Button, Notice, type FieldProps } from 'faifo-design'
import { RecordCloseTrigger, RecordFieldForm } from '../../../../ui/client/record-form.tsx'
import type { RecordDefinition } from '../../../../ui/client/record-runtime.tsx'
import { minorText, moneyMinor, percentOfMinor, scaleOf } from '../../../account/money.ts'
import type { Context } from '../order/shared.tsx'
import type { SaleOrderModalData } from '../order/types.ts'
import { paymentMoney } from './display.ts'

export const label = (c: Context, key: string, params?: Record<string, unknown>) =>
  c.t(`sale_backend.orderPayments.${key}`, params)
export const methodLabel = (c: Context, method: unknown) =>
  method ? c.t(`sale_backend.paymentMethod.method.${String(method)}`) : '—'

const field = (c: Context, name: string, caption: string, props: Partial<FieldProps> = {}): FieldProps => ({
  ...props,
  id: `sale-payment-${c.dialog?.name}-${name}`,
  name,
  label: label(c, caption),
  value: c.draft(name, String(props.value ?? '')),
  error: c.fieldError(name),
  disabled: c.busy,
})

const methods = (c: Context) => [
  { value: '', label: label(c, 'chooseMethod') },
  ...(c.data.choices.paymentMethods ?? []).map((row) => ({
    value: String(row.id),
    label: methodLabel(c, row.id),
  })),
]
const unconfigured = (c: Context, method: string) =>
  Boolean(method) &&
  !c.data.choices.paymentMethods?.some((row) => row.id === method && row.configured === true)

const submit = (c: Context, text: string, disabled = false) => [
  <RecordCloseTrigger>
    <Button variant="secondary" label={label(c, 'close')} />
  </RecordCloseTrigger>,
  <Button
    type="submit"
    variant="primary"
    label={label(c, text)}
    loading={c.busy}
    disabled={c.busy || disabled}
  />,
]

export const canCollectPayment = (c: Context) =>
  Boolean(
    c.data.orderPayments &&
      c.data.permissions.recordOrderPayment &&
      ['sent', 'sale'].includes(String(c.data.record.state)),
  )

export const canRequestRefund = (c: Context) =>
  Boolean(c.data.orderPayments?.sources.length && c.data.permissions.requestOrderRefund)

const collect = (c: Context) => {
  if (!canCollectPayment(c)) return null
  const basis = c.draft('basis', 'percent')
  const method = c.draft('method', '')
  const warning = unconfigured(c, method)
  const payment = c.data.orderPayments!
  const value = c.draft('value', '')
  let preview: string | undefined
  if (value && !c.fieldError('value')) {
    try {
      const scale = scaleOf(payment.currency)
      const amount =
        basis === 'percent'
          ? percentOfMinor(moneyMinor(payment.total, scale), value)
          : moneyMinor(value, scale)
      if (amount > 0n) preview = paymentMoney(c.data.lang, minorText(amount, scale), payment.currency)
    } catch {
      // Invalid numbers are explained on submit by the form schema.
    }
  }
  return (
    <RecordFieldForm
      kind={c.kind}
      command="collectPayment"
      columns={2}
      noValidate
      body={
        warning ? (
          <Notice tone="warning" title={label(c, 'methodUnavailable')} message="" />
        ) : preview ? (
          <Notice
            tone="info"
            title={label(c, 'receiptPreview', { amount: preview })}
            message={label(c, 'receiptHint')}
          />
        ) : null
      }
      fields={[
        field(c, 'kind', 'kind', {
          type: 'select',
          value: 'deposit',
          required: true,
          options: (c.data.record.state === 'sale' ? ['deposit', 'invoice'] : ['deposit']).map((value) => ({
            value,
            label: label(c, value),
          })),
        }),
        field(c, 'basis', 'basis', {
          type: 'select',
          value: basis,
          required: true,
          options: ['percent', 'amount'].map((value) => ({ value, label: label(c, value) })),
        }),
        field(c, 'value', basis === 'percent' ? 'percentValue' : 'amount', {
          inputMode: 'decimal',
          required: true,
        }),
        field(c, 'method', 'method', { type: 'select', required: true, options: methods(c) }),
        field(c, 'date', 'date', { type: 'date', value: c.data.paymentDate ?? '', required: true }),
        field(c, 'reference', 'reference', {
          required: method === 'transfer',
          placeholder: label(c, 'referencePlaceholder'),
        }),
        field(c, 'note', 'note', { type: 'textarea', span: 'full', rows: 2 }),
      ]}
      actions={submit(c, 'collect', warning)}
    />
  )
}

const refund = (c: Context) => {
  const payment = c.data.orderPayments
  if (!payment || !c.data.permissions.requestOrderRefund) return null
  if (!payment.sources.length)
    return <Notice tone="info" title={label(c, 'noRefund')} message={label(c, 'noRefundHint')} />
  const sourceId = c.draft('sourceId', payment.sources[0]!.id)
  const source = payment.sources.find((row) => row.id === sourceId)
  const method = c.draft('method', source?.method ?? '')
  const max = source && paymentMoney(c.data.lang, source.available, payment.currency)
  const warning = unconfigured(c, method)
  return (
    <RecordFieldForm
      kind={c.kind}
      command="requestRefund"
      columns={2}
      noValidate
      body={
        <Notice
          tone={warning ? 'warning' : 'info'}
          title={label(c, warning ? 'methodUnavailable' : 'refundApproval')}
          message={warning ? '' : label(c, 'refundHint')}
        />
      }
      fields={[
        field(c, 'sourceId', 'source', {
          type: 'select',
          value: sourceId,
          span: 'full',
          required: true,
          options: payment.sources.map((row) => ({
            value: row.id,
            label: [
              row.name,
              label(c, row.kind),
              methodLabel(c, row.method),
              paymentMoney(c.data.lang, row.available, payment.currency),
            ].join(' · '),
          })),
        }),
        field(c, 'amount', 'refundAmount', {
          inputMode: 'decimal',
          required: true,
          help: max ? label(c, 'maxRefund', { amount: max }) : undefined,
        }),
        field(c, 'method', 'refundMethod', {
          type: 'select',
          value: method,
          required: true,
          options: methods(c),
        }),
        field(c, 'reason', 'reason', { type: 'textarea', rows: 2, span: 'full', required: true }),
      ]}
      actions={submit(c, 'sendRefund', warning)}
    />
  )
}

const selected = (c: Context) => c.data.orderPayments?.items.find((row) => row.id === c.dialog?.params.id)

export const paymentDialogs: NonNullable<RecordDefinition<SaleOrderModalData>['dialogs']> = {
  collectPayment: { title: (c) => label(c, 'collect'), view: collect },
  requestRefund: { title: (c) => label(c, 'refundTitle'), view: refund },
  cancelPayment: {
    title: (c) => label(c, 'cancel'),
    view: (c) =>
      selected(c)?.own && c.data.permissions.cancelOrderPayment ? (
        <RecordFieldForm
          kind={c.kind}
          command="cancelPayment"
          noValidate
          fields={[field(c, 'reason', 'reason', { type: 'textarea', required: true, span: 'full' })]}
          actions={submit(c, 'cancel')}
        />
      ) : null,
  },
  approveRefund: {
    title: (c) => label(c, 'approve'),
    view: (c) => {
      const row = selected(c)
      if (!row || row.own || row.state !== 'requested' || !c.data.permissions.approveOrderRefund) return null
      return (
        <RecordFieldForm
          kind={c.kind}
          command="approveRefund"
          fields={[]}
          body={
            <Notice
              tone="info"
              title={paymentMoney(c.data.lang, row.amount, c.data.orderPayments!.currency)}
              message={row.note ?? ''}
            />
          }
          actions={submit(c, 'approve')}
        />
      )
    },
  },
}
