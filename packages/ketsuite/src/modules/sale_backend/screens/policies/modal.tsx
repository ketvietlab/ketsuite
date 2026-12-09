import { AppSwitcherHelp, Button, DescriptionList, Notice, RecordActions, Stack, Text } from 'faifo-design'
import { createRecordModal } from '../../../../ui/client/record-runtime.tsx'
import type { RecordContext, RecordDefinition } from '../../../../ui/client/record-runtime.tsx'
import { RecordCloseTrigger, RecordFieldForm } from '../../../../ui/client/record-form.tsx'
import { POLICY_KIND, POLICY_PATH } from './paths.ts'
import { INVOICE_POLICY_CHOICES, policyForm } from './form.ts'
import { policyRecordLabels } from './words.ts'
import type { PolicyModalData } from './types.ts'
import { SalePolicyHelp } from './help.tsx'
import { USER_RECORD_LABELS } from '../../../user/modal-labels.ts'
import { HELP } from '../../../product_backend/screens/help-words.ts'
type Context = RecordContext<PolicyModalData>
const lang = () => (typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'vi')
const t = (c: Context, key: string, params?: Record<string, string>) =>
  c.t(`sale_backend.policy.${key}`, params)
const formId = 'sale-policy-form'
const goods = (c: Context) => c.data.record.type === 'goods'
const words = (c: Context) => (c.data.lang === 'en' ? 'en' : 'vi')
export const salePolicyModalDefinition: RecordDefinition<PolicyModalData> = {
  kind: POLICY_KIND,
  size: 'small',
  labels: () => ({ ...USER_RECORD_LABELS[lang()], ...policyRecordLabels[lang()] }),
  context: {
    route: (id) => `${POLICY_PATH}/${encodeURIComponent(id)}/context?lang=${lang()}`,
    query: ['company', 'branch'],
  },
  title: (c) => c.data.record.name,
  body: (c) => (
    <>
      <Stack
        items={[
          <DescriptionList
            columns={3}
            items={[
              { id: 'code', label: t(c, 'defaultCode'), value: c.data.record.defaultCode || '—' },
              { id: 'category', label: t(c, 'categoryName'), value: c.data.record.categoryName || '—' },
              { id: 'type', label: t(c, 'type'), value: t(c, `type.${goods(c) ? 'goods' : 'service'}`) },
            ]}
          />,
          goods(c) ? (
            <RecordFieldForm
              kind={c.kind}
              id={formId}
              command="save"
              columns={1}
              fields={[
                {
                  id: `${formId}-invoicePolicy`,
                  name: 'invoicePolicy',
                  type: 'select',
                  label: t(c, 'policy'),
                  help: t(c, 'policyHelp'),
                  value: c.draft('invoicePolicy', c.data.record.invoicePolicy),
                  options: [
                    {
                      value: '',
                      label: t(c, 'followDefault', { policy: t(c, `policy.${c.data.goodsDefault}`) }),
                    },
                    ...INVOICE_POLICY_CHOICES.map((value) => ({ value, label: t(c, `policy.${value}`) })),
                  ],
                  error: c.fieldError('invoicePolicy'),
                  disabled: c.busy || !c.data.permissions.edit,
                },
              ]}
            />
          ) : (
            <Text>{t(c, 'serviceNote')}</Text>
          ),
          c.fieldError('expectedRevisionId') ? (
            <Notice tone="warning" title={c.fieldError('expectedRevisionId')!} message="" />
          ) : null,
        ]}
      />
      <SalePolicyHelp lang={words(c)} id="sale-policy-record-help" />
    </>
  ),
  actions: (c) => {
    const edit = goods(c) && c.data.permissions.edit
    return (
      <RecordActions
        actions={[
          <AppSwitcherHelp label={HELP[words(c)].trigger} />,
          <RecordCloseTrigger>
            <Button label={edit ? t(c, 'cancel') : c.t('recordModal.close')} variant="secondary" />
          </RecordCloseTrigger>,
          ...(edit
            ? [<Button type="submit" form={formId} label={t(c, 'save')} variant="primary" loading={c.busy} />]
            : []),
        ]}
      />
    )
  },
  commands: {
    save: {
      fn: 'sale.setInvoicePolicy',
      form: policyForm,
      input: (form, c) => ({
        templateId: c.id,
        invoicePolicy: String(form.get('invoicePolicy') ?? ''),
        expectedRevisionId: c.data.record.revisionId,
      }),
      after: 'close',
    },
  },
}
export const salePolicyModal = createRecordModal(salePolicyModalDefinition)
