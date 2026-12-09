import assert from 'node:assert/strict'
import { test } from 'node:test'
import { validateForm } from '@ketvietlab/ketjs-view'
import { customerDefinition } from '../packages/ketsuite/src/modules/sale_backend/screens/customers/page.tsx'
import {
  customerCreditForm,
  customerForm,
} from '../packages/ketsuite/src/modules/sale_backend/screens/customers/form.ts'
import { queryFromUrl } from '../packages/ketsuite/src/modules/sale_backend/screens/customers/query.ts'
import { saleTeamModalDefinition } from '../packages/ketsuite/src/modules/sale_backend/screens/teams/modal.tsx'
import { TEAM_NAME_MAX, teamForm } from '../packages/ketsuite/src/modules/sale_backend/screens/teams/form.ts'
import { teamQuery } from '../packages/ketsuite/src/modules/sale_backend/screens/teams/query.ts'

const team = { id: 't1', expectedRevisionId: null, name: 'Khách sỉ', leaderId: 'linh', memberIds: ['linh'] }

test('the team save command declares the form and the form keeps every key it sends', () => {
  assert.equal(saleTeamModalDefinition.commands!.save!.form, teamForm)
  const ok = validateForm(teamForm, { ...team, monthlyTarget: '1000000' })
  assert.equal(ok.valid, true)
  assert.deepEqual((ok.values as Record<string, unknown>).memberIds, ['linh'])
  assert.equal((ok.values as Record<string, unknown>).monthlyTarget, '1000000')
  assert.equal(validateForm(teamForm, { ...team, name: 'x'.repeat(TEAM_NAME_MAX) }).valid, true)
  assert.equal(validateForm(teamForm, { ...team, name: 'x'.repeat(TEAM_NAME_MAX + 1) }).valid, false)
  assert.equal(validateForm(teamForm, { ...team, name: '  ' }).valid, false)
  assert.equal(validateForm(teamForm, { ...team, leaderId: '' }).valid, false)
})

test('the customer commands declare their forms and the forms keep every key they send', () => {
  assert.equal(customerDefinition.commands!.save!.form, customerForm)
  assert.equal(customerDefinition.commands!.credit!.form, customerCreditForm)
  const save = validateForm(customerForm, {
    id: 'c1',
    expectedRevision: 0,
    kind: 'company',
    name: 'Lá Xanh',
    ref: '',
    vat: '',
    phone: '0909',
    email: '',
  })
  assert.equal(save.valid, true)
  assert.equal((save.values as Record<string, unknown>).kind, 'company')
  assert.equal(
    validateForm(customerForm, { id: 'c1', expectedRevision: 0, kind: 'person', name: '' }).valid,
    false,
  )
  assert.equal(
    validateForm(customerForm, { id: 'c1', expectedRevision: 0, kind: 'robot', name: 'x' }).valid,
    false,
  )
  const credit = {
    partnerId: 'c1',
    expectedRevision: 3,
    creditLimit: '5000000.50',
    buyerTaxKind: 'organisation',
  }
  const ok = validateForm(customerCreditForm, credit)
  assert.equal(ok.valid, true)
  assert.equal((ok.values as Record<string, unknown>).creditLimit, '5000000.50')
  assert.equal(validateForm(customerCreditForm, { partnerId: 'c1', expectedRevision: 3 }).valid, true)
  assert.equal(validateForm(customerCreditForm, { ...credit, creditLimit: '12,5' }).valid, false)
  assert.equal(validateForm(customerCreditForm, { ...credit, buyerTaxKind: 'vip' }).valid, false)
})

test('the list queries keep the filters, bound the page and drop the modal keys', () => {
  const teams = teamQuery(
    new URL(
      'https://x.test/admin/sales/teams?q=a&status=all&sort=target&dir=desc&page=0&record=sale.team:1&dialog=archive&company=c1',
    ),
  )
  assert.equal(teams.page, 1)
  assert.equal(new URL(teams.href, 'https://x.test').searchParams.has('record'), false)
  assert.equal(new URL(teams.href, 'https://x.test').searchParams.has('dialog'), false)
  assert.equal(new URL(teams.href, 'https://x.test').searchParams.get('status'), 'all')
  assert.equal(teamQuery(new URL('https://x.test/admin/sales/teams?pageSize=900')).pageSize, 100)
  const customers = queryFromUrl(
    new URL('https://x.test/admin/sales/customers?mine=1&over=1&page=2&create=1&dialog=credit&returnTo=%2Fx'),
  )
  const href = new URL(customers.href, 'https://x.test')
  assert.equal(href.searchParams.get('mine'), '1')
  assert.equal(href.searchParams.get('over'), '1')
  assert.equal(href.searchParams.has('create'), false)
  assert.equal(href.searchParams.has('dialog'), false)
  assert.equal(customers.page, 2)
})
