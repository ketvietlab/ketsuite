// The order's own dialogs: tags, salesperson and team, buyer, prices, optional sections, and
// the money steps (deposit, applying it, invoicing). The copy, discount, benefit and template
// dialogs live in their own files and join here through the page definition.

import { Button, Field, LinkButton, Notice, Stack, Text } from 'faifo-design'
import type { RecordDefinition } from '../../../../ui/client/record-runtime.tsx'
import { RecordFieldForm, recordStateSelectControl } from '../../../../ui/client/record-form.tsx'
import { customerField, invoiceToField, relationField, salesFields } from './fields.tsx'
import { invoiceDialog } from './invoice-preview.tsx'
import { openDeposits, postedInvoices } from './records.tsx'
import { field, options, t } from './shared.tsx'
import type { Context } from './shared.tsx'
import type { SaleOrderModalData } from './types.ts'

type Dialogs = NonNullable<RecordDefinition<SaleOrderModalData>['dialogs']>

const submit = (c: Context, label: string, disabled = c.busy) => [
  <Button type="submit" variant="primary" label={label} disabled={disabled} />,
]

export const orderDialogs: Dialogs = {
  tags: {
    title: (c) => t(c, 'tags.action'),
    size: 'small',
    view: (c) => (
      <RecordFieldForm
        kind={c.kind}
        command="tags"
        columns={1}
        fields={[
          relationField(
            c,
            'tagIds',
            'tags',
            {
              multiple: true,
              required: false,
              value: null,
              values: (c.data.record.tagIds as string[] | undefined) ?? [],
              options: options(c, 'tags'),
            },
            t(c, 'tags.choose'),
          ),
        ]}
        body={<Text>{t(c, 'tags.help')}</Text>}
        actions={submit(c, t(c, 'tags.save'))}
      />
    ),
  },
  sales: {
    title: (c) => t(c, 'sales.action'),
    size: 'small',
    view: (c) => (
      <RecordFieldForm
        kind={c.kind}
        command="sales"
        columns={1}
        fields={salesFields(c, false)}
        body={<Text>{t(c, 'sales.help')}</Text>}
        actions={submit(c, t(c, 'sales.save'))}
      />
    ),
  },
  buyer: {
    title: (c) => t(c, 'buyer.action'),
    size: 'small',
    view: (c) => (
      <RecordFieldForm
        kind={c.kind}
        command="buyer"
        columns={1}
        fields={[
          { ...customerField(c), value: c.draft('partnerId', String(c.data.record.partnerId ?? '')) },
          invoiceToField(c, String(c.data.record.invoiceToOrganisation === true)),
        ]}
        body={<Notice tone="info" title={t(c, 'buyer.title')} message={t(c, 'buyer.message')} />}
        actions={submit(c, t(c, 'buyer.apply'), c.busy || c.recordChanged)}
      />
    ),
  },
  prices: {
    title: (c) => t(c, 'prices.action'),
    size: 'small',
    view: (c) => (
      <RecordFieldForm
        kind={c.kind}
        command="prices"
        columns={1}
        fields={[
          relationField(c, 'pricelistId', 'pricelist', {
            required: false,
            value: String(c.data.record.pricelistId ?? '') || null,
            options: options(c, 'pricelists'),
          }),
        ]}
        body={<Notice tone="info" title={t(c, 'prices.title')} message={t(c, 'prices.message')} />}
        actions={submit(c, t(c, 'prices.apply'), c.busy || c.recordChanged)}
      />
    ),
  },
  optionalSections: {
    title: (c) => t(c, 'grid.optionalSections'),
    view: (c) => (
      <RecordFieldForm
        kind={c.kind}
        command="optionalSections"
        fields={[]}
        body={
          c.recordChanged ? (
            <Notice tone="warning" title={t(c, 'grid.saveBeforeSections')} message="" />
          ) : (
            <Stack
              items={c.data.record.lines
                .filter((line) => line.displayType === 'section')
                .map((line, index) => (
                  <Field
                    id={`sale-optional-${index}`}
                    name="sectionIds"
                    label={String(line.name)}
                    type="checkbox"
                    submitValue={String(line.id)}
                    checked={c.draftChecked('sectionIds', String(line.id), line.optionalSection === true)}
                    disabled={c.busy}
                  />
                ))}
            />
          )
        }
        actions={submit(
          c,
          t(c, 'grid.save'),
          c.busy || c.recordChanged || !c.data.permissions.setOptionalSections,
        )}
      />
    ),
  },
  deposit: {
    title: (c) => t(c, 'action.collectDeposit'),
    view: (c) => {
      // The reader's choice picks the command, so the schema requires the one number they name.
      const mode = c.state('mode', 'percent') === 'amount' ? 'amount' : 'percent'
      const modeField = field(c, 'mode', 'deposit', { type: 'select', value: mode })
      const methods = (c.data.choices.paymentMethods ?? []) as Array<{ id: string; configured: boolean }>
      const method = c.state('method', 'transfer')
      const methodField = field(c, 'method', 'depositMethod', { type: 'select', value: method })
      const unconfigured = methods.find((row) => row.id === method)?.configured !== true
      const mayConfigure = c.data.permissions.savePaymentMethod === true
      const methodError = unconfigured
        ? t(c, mayConfigure ? 'deposit.unconfiguredAccounting' : 'deposit.unconfiguredSale')
        : c.fieldError('method')
      const refused = ['value', 'percent', 'amount', 'method', 'date'].some((name) => c.fieldError(name))
      return (
        <Stack
          items={[
            <Notice
              tone="info"
              title={t(c, 'deposit.notInvoice')}
              message={t(c, 'deposit.notInvoiceHint')}
            />,
            refused ? (
              <Notice
                tone="danger"
                title={c.t('recordModal.errorTitle')}
                message={t(c, 'deposit.checkFields')}
              />
            ) : null,
            unconfigured ? (
              <Notice
                tone="danger"
                title={t(c, 'deposit.unconfigured', { method: t(c, `deposit.method.${method}`) })}
                message=""
                actions={
                  mayConfigure ? (
                    <LinkButton
                      href="/admin/sales/payment-methods"
                      label={t(c, 'deposit.openMethods')}
                      variant="secondary"
                    />
                  ) : undefined
                }
              />
            ) : null,
            <RecordFieldForm
              kind={c.kind}
              command={mode === 'amount' ? 'depositAmount' : 'deposit'}
              noValidate
              fields={[
                {
                  ...modeField,
                  label: t(c, 'deposit.mode'),
                  control: recordStateSelectControl({
                    id: modeField.id ?? 'sale-deposit-mode',
                    name: 'mode',
                    state: 'mode',
                    value: mode,
                    options: ['percent', 'amount'].map((value) => ({
                      value,
                      label: t(c, `deposit.mode.${value}`),
                    })),
                    disabled: c.busy,
                  }),
                },
                {
                  ...field(c, 'value', 'deposit', { required: true, inputMode: 'decimal' }),
                  label: t(c, 'deposit.value'),
                  error: c.fieldError('value') ?? c.fieldError('percent') ?? c.fieldError('amount'),
                },
                {
                  ...methodField,
                  label: t(c, 'field.depositMethod'),
                  error: methodError,
                  control: recordStateSelectControl({
                    id: methodField.id ?? 'sale-deposit-method',
                    name: 'method',
                    state: 'method',
                    value: method,
                    options: ['cash', 'transfer', 'cod', 'card'].map((value) => ({
                      value,
                      label: t(c, `deposit.method.${value}`),
                    })),
                    disabled: c.busy,
                    invalid: Boolean(methodError),
                    describedBy: methodError ? `${methodField.id}-error` : null,
                  }),
                },
                field(c, 'date', 'depositDate', { type: 'date' }),
                field(c, 'memo', 'memo'),
              ]}
              actions={submit(c, t(c, 'action.collectDeposit'), c.busy || unconfigured)}
            />,
          ]}
        />
      )
    },
  },
  applyDeposit: {
    title: (c) => t(c, 'action.applyDeposit'),
    view: (c) => (
      <RecordFieldForm
        kind={c.kind}
        command="applyDeposit"
        fields={[
          relationField(c, 'paymentId', 'deposit', {
            options: openDeposits(c).map((row) => ({
              value: String(row.id),
              label: `${String(row.name)} · ${String(row.unappliedLabel ?? row.unapplied)}`,
            })),
            required: true,
          }),
          relationField(c, 'invoiceId', 'invoice', {
            options: postedInvoices(c).map((row) => ({ value: String(row.id), label: String(row.name) })),
            required: true,
          }),
        ]}
        actions={submit(c, t(c, 'action.applyDeposit'))}
      />
    ),
  },
  bill: invoiceDialog,
}
