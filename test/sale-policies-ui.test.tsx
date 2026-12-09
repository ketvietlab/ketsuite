import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderToString, validateForm, type TemplateResult } from '@ketvietlab/ketjs-view'
import { salePolicyModalDefinition as definition } from '../packages/ketsuite/src/modules/sale_backend/screens/policies/modal.tsx'
import { policyForm } from '../packages/ketsuite/src/modules/sale_backend/screens/policies/form.ts'
import { policyQuery } from '../packages/ketsuite/src/modules/sale_backend/screens/policies/query.ts'
import { policyMessages } from '../packages/ketsuite/src/modules/sale_backend/screens/policies/words.ts'
import type { PolicyModalData } from '../packages/ketsuite/src/modules/sale_backend/screens/policies/types.ts'
import type { RecordContext } from '../packages/ketsuite/src/ui/client/record-runtime.tsx'

const data: PolicyModalData = {
  lang: 'en',
  record: {
    id: 'product',
    name: 'Product',
    defaultCode: 'P1',
    categoryName: 'Goods',
    type: 'goods',
    invoicePolicy: 'delivery',
    setting: 'own',
    revisionId: 'revision',
  },
  goodsDefault: 'order',
  permissions: { edit: true },
}
const context = (patch: Partial<PolicyModalData> = {}): RecordContext<PolicyModalData> => ({
  id: 'product',
  kind: 'sale.invoicePolicy',
  creating: false,
  tab: '',
  data: { ...data, ...patch },
  t: (key) => key,
  outcome: () => null,
  fieldError: () => null,
  draft: (_name, fallback = '') => fallback,
  draftChecked: (_name, _value, fallback = false) => fallback,
  busy: false,
  dialog: null,
  href: () => '',
  state: (_key, fallback = '') => fallback,
})
const render = (value: unknown) => renderToString(value as TemplateResult)

test('a goods policy edits one select and sends the product, the choice and the revision', () => {
  const c = context()
  assert.match(render(definition.body!(c)), /<select/)
  const form = new FormData()
  form.set('invoicePolicy', 'delivery')
  assert.deepEqual(definition.commands!.save!.input!(form, c, {}), {
    templateId: 'product',
    invoicePolicy: 'delivery',
    expectedRevisionId: 'revision',
  })
})

test('the save command declares the form schema', () => {
  assert.equal(definition.commands!.save!.form, policyForm)
  const ok = { templateId: 'product', expectedRevisionId: 'revision' }
  for (const invoicePolicy of ['', 'order', 'delivery'])
    assert.equal(validateForm(policyForm, { ...ok, invoicePolicy }).valid, true, invoicePolicy)
  assert.equal(validateForm(policyForm, { ...ok, invoicePolicy: 'never' }).valid, false)
  assert.equal(validateForm(policyForm, { invoicePolicy: 'order' }).valid, false)
})

test('a service or a viewer without edit gets no control', () => {
  const service = context({ record: { ...data.record, type: 'service' } })
  assert.doesNotMatch(render(definition.body!(service)), /<select/)
  assert.doesNotMatch(render(definition.actions!(service)), /type="submit"/)
  const readOnly = context({ permissions: { edit: false } })
  assert.doesNotMatch(render(definition.actions!(readOnly)), /type="submit"/)
})

test('the list query keeps the setting filter, bounds the page and drops the modal state', () => {
  const query = policyQuery(
    new URL(
      'http://local/admin/sales/invoicing-policies?setting=own&dir=desc&record=sale.invoicePolicy%3Ap&page=3&pageSize=0',
    ),
  )
  assert.equal(query.page, 3)
  assert.equal(query.pageSize, 50)
  assert.match(query.href, /setting=own/)
  assert.doesNotMatch(query.href, /record=/)
})

test('both languages word the same keys', () => {
  assert.deepEqual(Object.keys(policyMessages.vi).sort(), Object.keys(policyMessages.en).sort())
})
