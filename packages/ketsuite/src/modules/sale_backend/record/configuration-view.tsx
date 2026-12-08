import { ActionGroup, AppSwitcherHelp, Button, Stack, Surface, Text } from 'faifo-design'
import type { FieldProps } from 'faifo-design'
import { createRecordPage, type RecordDefinition } from '../../../ui/client/record-runtime.tsx'
import { RecordCloseTrigger, RecordFieldForm } from '../../../ui/client/record-form.tsx'
import { USER_RECORD_LABELS } from '../../user/modal-labels.ts'
import { HELP } from '../../product_backend/screens/help-words.ts'
import { SalesConfigurationHelp } from '../screens/configuration-help.tsx'

type Data = {
  record: {
    revision: number
    requireProduct: boolean
    saleWarnings: boolean
    quotationValidityDays: number | null
    lockConfirmed: boolean
    goodsInvoicePolicy: 'order' | 'delivery'
  }
  save: boolean
  lang: 'vi' | 'en'
}
type Context = Parameters<NonNullable<RecordDefinition<Data>['body']>>[0]
const t = (c: Context, key: string) => c.t(`sale_backend.configuration.${key}`)
const check = (c: Context, name: keyof Data['record'], label: string, help?: string): FieldProps => ({
  id: `sale-configuration-${name}`,
  name,
  type: 'checkbox',
  submitValue: '1',
  checked: c.draftChecked(name, '1', c.data.record[name] === true),
  label: t(c, label),
  ...(help ? { help: t(c, help) } : {}),
  error: c.fieldError(name),
  disabled: c.busy || !c.data.save,
})
const save = (c: Context) =>
  c.data.save
    ? [<Button type="submit" label={c.t('recordModal.save')} variant="primary" disabled={c.busy} />]
    : []
const flag = (form: FormData, name: string) => form.get(name) === '1'
const lang = () => (typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'vi')
export const salesConfigurationDefinition: RecordDefinition<Data> = {
  kind: 'sale.configuration',
  labels: () => USER_RECORD_LABELS[lang()],
  context: { route: () => `/admin/sales/configuration/context?lang=${lang()}`, query: ['company', 'branch'] },
  title: (c) => c.t('sale_backend.configuration.title'),
  pageActions: (c) => (
    <ActionGroup
      actions={[
        <SalesConfigurationHelp lang={c.data.lang} />,
        <AppSwitcherHelp label={HELP[c.data.lang].trigger} />,
        <RecordCloseTrigger>
          <Button label={c.t('recordModal.close')} variant="secondary" />
        </RecordCloseTrigger>,
      ]}
    />
  ),
  body: (c) => (
    <Stack
      items={[
        <Surface
          body={
            <RecordFieldForm
              id="sale-configuration-form"
              kind={c.kind}
              command="save"
              fields={[
                check(c, 'saleWarnings', 'warnings', 'warningsHint'),
                {
                  ...check(c, 'requireProduct', 'requireProduct', 'hint'),
                  error: c.fieldError('expectedRevision'),
                },
              ]}
              actions={save(c)}
            />
          }
        />,
        // What a new quotation asks for (D20). Online signature and payment wait for the customer portal
        // (#1672): their fields stay off this form, and leaving them out of the save keeps their stored values.
        <Surface
          title={t(c, 'quotations')}
          body={
            <RecordFieldForm
              id="sale-configuration-quotations"
              kind={c.kind}
              command="saveQuotations"
              fields={[
                {
                  id: 'sale-configuration-quotationValidityDays',
                  name: 'quotationValidityDays',
                  type: 'number',
                  min: 1,
                  max: 365,
                  step: '1',
                  inputMode: 'numeric',
                  label: t(c, 'validity'),
                  help: t(c, 'validityHint'),
                  value: c.draft('quotationValidityDays', String(c.data.record.quotationValidityDays ?? '')),
                  error: c.fieldError('quotationValidityDays'),
                  disabled: c.busy || !c.data.save,
                },
              ]}
              body={<Text>{t(c, 'newOnly')}</Text>}
              actions={save(c)}
            />
          }
        />,
        // What happens when a quotation is confirmed (D20).
        <Surface
          title={t(c, 'orders')}
          body={
            <RecordFieldForm
              id="sale-configuration-orders"
              kind={c.kind}
              command="saveOrders"
              fields={[
                check(c, 'lockConfirmed', 'lock', 'lockHint'),
                {
                  id: 'sale-configuration-goodsInvoicePolicy',
                  name: 'goodsInvoicePolicy',
                  type: 'select',
                  label: t(c, 'invoicePolicy'),
                  help: t(c, 'invoicePolicyHint'),
                  value: c.draft('goodsInvoicePolicy', c.data.record.goodsInvoicePolicy),
                  options: ['order', 'delivery'].map((value) => ({
                    value,
                    label: c.t(`sale_backend.invoicePolicy.${value}`),
                  })),
                  error: c.fieldError('goodsInvoicePolicy'),
                  disabled: c.busy || !c.data.save,
                },
              ]}
              actions={save(c)}
            />
          }
        />,
      ]}
    />
  ),
  commands: {
    save: {
      fn: 'sale.saveConfiguration',
      input: (form, c) => ({
        saleWarnings: flag(form, 'saleWarnings'),
        requireProduct: flag(form, 'requireProduct'),
        expectedRevision: c.data.record.revision,
      }),
      after: 'reload',
    },
    saveQuotations: {
      fn: 'sale.saveConfiguration',
      input: (form, c) => ({
        quotationValidityDays: String(form.get('quotationValidityDays') ?? '').trim()
          ? Number(form.get('quotationValidityDays'))
          : null,
        expectedRevision: c.data.record.revision,
      }),
      after: 'reload',
    },
    saveOrders: {
      fn: 'sale.saveConfiguration',
      input: (form, c) => ({
        lockConfirmed: flag(form, 'lockConfirmed'),
        goodsInvoicePolicy: String(form.get('goodsInvoicePolicy') ?? 'order'),
        expectedRevision: c.data.record.revision,
      }),
      after: 'reload',
    },
  },
}
export const salesConfigurationPage = createRecordPage(salesConfigurationDefinition, {
  path: () => '/admin/sales/configuration',
})
