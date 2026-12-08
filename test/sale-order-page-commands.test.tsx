import assert from 'node:assert/strict'
import { test } from 'node:test'
import { validateForm } from '@ketvietlab/ketjs-view'
import type { RecordContext } from '../packages/ketsuite/src/ui/client/record-runtime.tsx'
import {
  saleOrderModalDefinition as definition,
  saleOrderPageDefinition as pageDefinition,
  type SaleOrderModalData,
} from '../packages/ketsuite/src/modules/sale_backend/screens/order/page.tsx'
import {
  depositAmountForm,
  depositPercentForm,
  orderCreateForm,
} from '../packages/ketsuite/src/modules/sale_backend/screens/order/form.ts'

const context = (record: Record<string, unknown> = {}): RecordContext<SaleOrderModalData> => ({
  id: 'order-1',
  kind: 'sale.order',
  creating: false,
  tab: 'info',
  presentation: 'page',
  data: {
    record: { state: 'draft', revision: 7, lines: [], pickings: [], invoices: [], ...record },
    permissions: {},
    choices: {},
    lang: 'en',
    draftId: 'draft-uuid',
  },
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
const posted = (fields: Record<string, string | string[]>): FormData => {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields))
    for (const one of Array.isArray(value) ? value : [value]) form.append(name, one)
  return form
}
const command = (name: string) => definition.commands![name]!
const sent = (name: string, form: FormData, c = context()) =>
  command(name).input(form, c, {} as never) as Record<string, unknown>

test('the page keeps its state in a Store and Mirror and never shows a stale cached order', () => {
  assert.equal(typeof pageDefinition.pageRuntime, 'function')
  assert.equal(pageDefinition.cache, false)
})

test('the create command declares the form schema and the form keeps every key it sends', () => {
  assert.equal(command('create').form, orderCreateForm)
  const input = sent(
    'create',
    posted({
      partnerId: 'customer-1',
      warehouseId: 'warehouse-1',
      pricelistId: 'retail',
      clientOrderRef: 'PO-9',
      shippingPolicy: 'one',
      notes: 'Giao buổi sáng',
    }),
  )
  assert.equal(input.id, 'draft-uuid')
  const checked = validateForm(orderCreateForm, input)
  assert.equal(checked.valid, true)
  for (const key of Object.keys(input))
    assert.equal((checked.values as Record<string, unknown>)[key], input[key], `${key} survives the schema`)
  assert.equal(validateForm(orderCreateForm, { id: 'x', warehouseId: 'w' }).valid, false)
  assert.equal(validateForm(orderCreateForm, { id: 'x', partnerId: 'p' }).valid, false)
  assert.equal(
    validateForm(orderCreateForm, { id: 'x', partnerId: 'p', warehouseId: 'w', shippingPolicy: 'drone' })
      .valid,
    false,
  )
})

test('a command that changes the order sends its id and the revision it was read at', () => {
  const one = (name: string, fields: Record<string, string | string[]> = {}) => sent(name, posted(fields))
  const cases: Array<[string, Record<string, string | string[]>]> = [
    ['buyer', { partnerId: 'customer-2', invoiceToOrganisation: 'true' }],
    ['prices', { pricelistId: 'wholesale' }],
    ['optionalSections', { sectionIds: ['s1', 's2'] }],
    ['saveDeliveryPromise', { shippingPolicy: 'one', commitmentDate: '2026-12-31' }],
    ['confirm', {}],
    ['cancel', {}],
  ]
  for (const [name, fields] of cases) {
    const input = one(name, fields)
    assert.equal(input.id, 'order-1', `${name} names the order`)
    assert.equal(input.expectedRevision, 7, `${name} names the revision`)
  }
  assert.deepEqual(one('optionalSections', { sectionIds: ['s1', 's2'] }).sectionIds, ['s1', 's2'])
  assert.equal(
    one('buyer', { partnerId: 'customer-2', invoiceToOrganisation: 'true' }).invoiceToOrganisation,
    true,
  )
  assert.equal(one('saveDeliveryPromise', { shippingPolicy: 'one' }).commitmentDate, null)
  assert.equal(command('confirm').route, '/admin/sales/order-command')
  assert.equal(one('confirm').command, 'confirmOrder')
  assert.equal(one('cancel').command, 'cancelOrder')
})

test('the money steps send the order, a fresh draft id and only the values the form holds', () => {
  const bill = sent('bill', posted({ journalId: 'sales', revenueAccountId: 'rev', taxAccountId: '' }))
  assert.deepEqual(bill, {
    id: 'draft-uuid',
    orderId: 'order-1',
    journalId: 'sales',
    revenueAccountId: 'rev',
  })
  const percent = sent('deposit', posted({ mode: 'percent', value: '30', journalId: 'bank' }))
  assert.deepEqual(percent, { id: 'draft-uuid', orderId: 'order-1', percent: '30', journalId: 'bank' })
  assert.equal(sent('depositAmount', posted({ mode: 'amount', value: '1000' })).amount, '1000')
  assert.deepEqual(sent('applyDeposit', posted({ paymentId: 'p1', invoiceId: 'i1' })), {
    orderId: 'order-1',
    paymentId: 'p1',
    invoiceId: 'i1',
  })
})

test('a sales change names the team only when it changed', () => {
  const c = context({ teamId: 'team-a' })
  assert.deepEqual(sent('sales', posted({ userId: 'u2', teamId: 'team-a' }), c), {
    id: 'order-1',
    userId: 'u2',
  })
  assert.deepEqual(sent('sales', posted({ userId: 'u2', teamId: 'team-b' }), c), {
    id: 'order-1',
    userId: 'u2',
    teamId: 'team-b',
  })
})

test('collecting a deposit refuses every wrong control at once, including the ones left empty', () => {
  assert.equal(command('deposit').form, depositPercentForm)
  assert.equal(command('depositAmount').form, depositAmountForm)
  // 1000% with no receivable account chosen: the owner saw nothing happen until the account was picked.
  const refused = validateForm(
    depositPercentForm,
    sent('deposit', posted({ mode: 'percent', value: '1000', journalId: 'bank' })),
  )
  assert.equal(refused.valid, false)
  assert.deepEqual(refused.issues.map((issue) => issue.field).sort(), ['percent', 'receivableAccountId'])
  // Nothing typed at all: the value and both choices are each named.
  const empty = validateForm(depositPercentForm, sent('deposit', posted({ mode: 'percent', value: '' })))
  assert.deepEqual(empty.issues.map((issue) => issue.field).sort(), [
    'journalId',
    'percent',
    'receivableAccountId',
  ])
  const amount = validateForm(depositAmountForm, sent('depositAmount', posted({ mode: 'amount', value: '' })))
  assert.ok(amount.issues.some((issue) => issue.field === 'amount'))
  // A refusal on the typed number lands on the one control that holds it, whichever mode named it.
  assert.equal(command('deposit').issueField!('percent', posted({}), context()), 'value')
  assert.equal(command('depositAmount').issueField!('amount', posted({}), context()), 'value')
  const good = validateForm(
    depositPercentForm,
    sent('deposit', posted({ mode: 'percent', value: '30', journalId: 'bank', receivableAccountId: 'ar' })),
  )
  assert.equal(good.valid, true)
})
