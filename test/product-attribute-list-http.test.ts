import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Row } from '@ketvietlab/ketjs'
import { boot } from './fixtures/sale/commerce.ts'
import type { AttributeAnswer } from '../packages/ketsuite/src/modules/product_backend/screens/attributes/types.ts'
import type { AttributeModalData } from '../packages/ketsuite/src/modules/product_backend/screens/attributes/types.ts'

const draft = (id: string, name: string, extra: Row = {}) => ({
  id,
  name,
  displayType: 'pills',
  createVariant: 'always',
  sequence: 10,
  values: [
    { id: `${id}-b`, name: 'Xanh' },
    { id: `${id}-a`, name: 'Đỏ' },
  ],
  ...extra,
})
async function catalogue(t: Parameters<typeof boot>[0]) {
  const run = await boot(t)
  await run.save('product.saveAttributeDraft', draft('color', 'Màu sắc'))
  await run.save(
    'product.saveAttributeDraft',
    draft('material', 'Chất liệu', {
      displayType: 'select',
      createVariant: 'no_variant',
      sequence: 20,
      values: [{ id: 'cotton', name: 'Cotton' }],
    }),
  )
  await run.save('product.saveAttributeDraft', draft('size', 'Kích cỡ', { sequence: 30, values: [] }))
  await run.save('product.saveRecord', {
    id: 'shirt',
    name: 'Shirt',
    type: 'goods',
    defaultCode: 'SHIRT',
    uomId: 'each',
  })
  return run
}
const read = async (run: Awaited<ReturnType<typeof catalogue>>, input: Row) =>
  (await run.app.client.call<AttributeAnswer>('product_backend.searchAttributes', input)).value

test('the paged attribute read filters, searches values, sorts and bounds the page', async (t) => {
  const run = await catalogue(t)
  const all = await read(run, { href: '/admin/product/attributes' })
  assert.deepEqual(
    all.rows.map((row) => row.id),
    ['color', 'material', 'size'],
    'the default order is the attributes sequence',
  )
  assert.equal(all.total, 3)
  assert.equal(all.isEmpty, false)
  assert.deepEqual(
    all.rows[0]!.values.map((value) => value.name),
    ['Xanh', 'Đỏ'],
    'a row carries its values in their saved order',
  )
  assert.match(all.rows[0]!.editHref, /record=product\.attribute(?::|%3A)color/)
  const searched = await read(run, { href: '/admin/product/attributes?q=do' })
  assert.deepEqual(
    searched.rows.map((row) => row.id),
    ['color'],
    'the search reads value names, without accents',
  )
  const filtered = await read(run, {
    href: '/admin/product/attributes?displayType=select,pills&createVariant=always&record=product.attribute:x',
  })
  assert.deepEqual(
    filtered.rows.map((row) => row.id),
    ['color', 'size'],
    'values in one group are OR, groups are AND, record is dropped',
  )
  assert.ok(!filtered.query.href.includes('record='))
  assert.equal((await read(run, { href: '/admin/product/attributes?displayType=bogus' })).total, 3)
  const byName = await read(run, { href: '/admin/product/attributes?sort=name&dir=desc' })
  assert.deepEqual(
    byName.rows.map((row) => row.id),
    ['color', 'size', 'material'],
  )
  const paged = await read(run, { href: '/admin/product/attributes?page=99', pageSize: 2 })
  assert.equal(paged.page, 2)
  assert.equal(paged.pages, 2)
  assert.equal(paged.rows.length, 1)
  assert.ok(paged.previous)
  assert.equal(paged.next, undefined)
})

test('the modal context keeps the domain contract the list opens', async (t) => {
  const run = await catalogue(t)
  const context = (await run.call('product.attributeModalContext', { id: 'color', locale: 'en' }))
    .data as AttributeModalData
  assert.equal(context.record.id, 'color')
  assert.equal(context.permissions.save, true)
  assert.equal(context.record.values.length, 2)
  const created = (await run.call('product.attributeModalContext', { locale: 'vi' }))
    .data as AttributeModalData
  assert.equal(created.record.id, '')
  assert.equal(await run.call('product.attributeModalContext', { id: 'missing' }), null)
})

test('the list read follows the real Commerce accountant role: view without save', async (t) => {
  const run = await catalogue(t)
  assert.equal(
    (await run.app.fixture.call<Row>('user.syncRoleTemplates', {}, { actor: 'system:role-templates' })).value
      .ok,
    true,
  )
  await run.fixture('user.createUser', {
    id: 'accountant',
    login: 'accountant',
    name: 'Accountant',
    password: 'test-password',
    defaultCompanyId: 'acme',
  })
  await run.fixture('user.grantCompany', {
    id: 'accountant-acme',
    userId: 'accountant',
    companyId: 'acme',
  })
  await run.fixture('user.assignRole', {
    id: 'accountant-role',
    userId: 'accountant',
    roleId: 'commerce.accountant',
  })
  await run.app.client.login({ login: 'accountant', password: 'test-password' })
  const answer = await read(run, { href: '/admin/product/attributes' })
  assert.equal(answer.total, 3)
  const context = (await run.call('product.attributeModalContext', { id: 'color' }))
    .data as AttributeModalData
  assert.equal(context.permissions.save, false)
  assert.equal(await run.call('product.attributeModalContext', {}), null)
  await assert.rejects(() => run.call('product.saveAttributeDraft', draft('forged', 'Forged')), {
    status: 403,
  })
})
