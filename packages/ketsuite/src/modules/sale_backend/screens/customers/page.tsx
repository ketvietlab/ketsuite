// The customer page: the record definition the browser runs. The contact form saves through
// `sale.saveCustomer`, the credit dialog through `sale.saveCustomerCredit`; each command declares
// its schema from form.ts. Fields live in fields.tsx and the cards in cards.tsx.

import { ActionGroup, AppSwitcherHelp, Button, Stack, Surface } from 'faifo-design'
import { createRecordPage } from '../../../../ui/client/record-runtime.tsx'
import type { RecordDefinition } from '../../../../ui/client/record-runtime.tsx'
import { RecordCloseTrigger, RecordFieldForm } from '../../../../ui/client/record-form.tsx'
import { USER_RECORD_LABELS } from '../../../user/modal-labels.ts'
import { HELP } from '../../../product_backend/screens/help-words.ts'
import { paymentTermPicker } from '../order/payment-term-picker.ts'
import { creditCard, invoices, orders } from './cards.tsx'
import { buyerTaxKindOf, contactFields, field, relation } from './fields.tsx'
import { BUYER_TAX_KINDS, customerCreditForm, customerForm } from './form.ts'
import { CustomerHelp } from './help.tsx'
import { CUSTOMER_FORM_ID, customerText as t, pageLang } from './page-text.ts'
import {
  CUSTOMER_CREDIT_FN,
  CUSTOMER_KIND,
  CUSTOMER_SAVE_FN,
  customerContextPath,
  customerPath,
} from './paths.ts'
import type { CustomerPageData } from './types.ts'

export const customerDefinition: RecordDefinition<CustomerPageData> = {
  kind: CUSTOMER_KIND,
  labels: () => USER_RECORD_LABELS[pageLang()],
  context: {
    route: (id) => `${customerContextPath(id)}?lang=${pageLang()}`,
    query: ['company', 'branch'],
  },
  title: (c) => (c.creating ? t(c, 'new') : String(c.data.record.name)),
  pageActions: (c) => (
    <ActionGroup
      actions={[
        <CustomerHelp lang={c.data.lang} />,
        <AppSwitcherHelp label={HELP[c.data.lang].trigger} />,
        <RecordCloseTrigger>
          <Button label={c.t('recordModal.close')} />
        </RecordCloseTrigger>,
        ...(c.data.save
          ? [
              <Button
                type="submit"
                form={CUSTOMER_FORM_ID}
                variant="primary"
                label={t(c, 'save')}
                disabled={c.busy}
              />,
            ]
          : []),
      ]}
    />
  ),
  body: (c) => (
    <Stack
      items={[
        <Surface
          title={t(c, 'contact')}
          body={
            <RecordFieldForm
              id={CUSTOMER_FORM_ID}
              kind={c.kind}
              command="save"
              fields={contactFields(c)}
              actions={[]}
            />
          }
        />,
        ...(c.creating ? [] : [creditCard(c), orders(c), invoices(c)]),
      ]}
    />
  ),
  dialogs: {
    credit: {
      title: (c) => t(c, 'creditEdit'),
      size: 'small',
      view: (c) => (
        <RecordFieldForm
          kind={c.kind}
          command="credit"
          columns={1}
          fields={[
            relation(
              c,
              'paymentTermId',
              'paymentTerm',
              'terms',
              c.data.credit,
              paymentTermPicker((key) => c.t(key), c.data.lang, c.data.paymentTerms),
            ),
            field(c, 'creditLimit', {
              type: 'text',
              inputMode: 'decimal',
              help: t(c, 'creditLimitHint'),
              disabled: c.busy || !c.data.credit,
            }),
            // Whose tax their order lines start from: each product's own, or the one it keeps for
            // organisations. A person decides; the partner's kind does not.
            field(c, 'buyerTaxKind', {
              type: 'select',
              value: c.draft('buyerTaxKind', buyerTaxKindOf(c)),
              options: BUYER_TAX_KINDS.map((value) => ({
                value,
                label: t(c, 'buyerTax.' + value),
              })),
              help: t(c, 'buyerTaxKindHint'),
              disabled: c.busy || !c.data.credit,
            }),
          ]}
          actions={[
            <Button
              type="submit"
              label={t(c, 'creditSave')}
              variant="primary"
              disabled={c.busy || !c.data.credit}
            />,
          ]}
        />
      ),
    },
  },
  commands: {
    save: {
      fn: CUSTOMER_SAVE_FN,
      form: customerForm,
      input: (form, c) => ({
        id: c.creating ? c.data.draftId : c.id,
        expectedRevision: Number(c.data.record.revision ?? 0),
        kind: String(form.get('kind') ?? 'person'),
        name: String(form.get('name') ?? ''),
        ref: String(form.get('ref') ?? ''),
        vat: String(form.get('vat') ?? ''),
        phone: String(form.get('phone') ?? ''),
        email: String(form.get('email') ?? ''),
        salespersonId: String(form.get('salespersonId') ?? '') || undefined,
        pricelistId: String(form.get('pricelistId') ?? '') || undefined,
      }),
      after: 'open',
    },
    credit: {
      fn: CUSTOMER_CREDIT_FN,
      form: customerCreditForm,
      input: (form, c) => ({
        partnerId: c.id,
        expectedRevision: Number(c.data.record.revision ?? 0),
        creditLimit: String(form.get('creditLimit') ?? '').trim() || undefined,
        paymentTermId: String(form.get('paymentTermId') ?? '') || undefined,
        buyerTaxKind: String(form.get('buyerTaxKind') ?? '') || undefined,
      }),
      after: 'reload',
    },
  },
}

export const customerPage = createRecordPage(customerDefinition, {
  path: customerPath,
})
