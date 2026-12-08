import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Row } from '@ketvietlab/ketjs'
import type { TemplateModalData } from '../packages/ketsuite/src/modules/product_backend/screens/template/types.ts'
import { productWithRecordSave } from '../packages/ketsuite/src/modules/product/record/save-extension.ts'
import productModule from '../packages/ketsuite/src/modules/product/index.ts'
import { boot } from './fixtures/sale/commerce.ts'

// The product page's read in Commerce (`productBackendWith({ variantManufacturing: true })`): each
// variant's line gets its bill of materials and whether a sale makes it to order, from manufacturing's
// own functions, and only for a reader who may call them.

const contextOf = async (client: { get: (path: string) => Promise<Response> }, id: string) => {
  const response = await client.get(`/admin/product/templates/${id}/context?lang=en&company=acme`)
  assert.equal(response.status, 200)
  return ((await response.json()) as { data: TemplateModalData; messages: Row }).data
}

test('each variant line reads its bill of materials and made-to-order flag from manufacturing', async (t) => {
  const r = await boot(t)
  await r.save('product.saveRecord', {
    id: 'jam',
    name: 'Jam',
    defaultCode: 'JAM',
    type: 'goods',
    uomId: 'each',
  })
  await r.save('product.saveRecord', {
    id: 'tea',
    name: 'Tea',
    defaultCode: 'TEA',
    type: 'goods',
    uomId: 'each',
  })
  await r.save('manufacturing.saveBom', {
    id: 'jam-bom',
    code: 'BOM/JAM',
    productId: 'jam:default',
    productQty: '12',
    productUomId: 'each',
    lines: [],
    operations: [],
  })
  await r.save('manufacturing.saveMakeToOrder', { added: ['tea:default'] })

  const jam = await contextOf(r.app.client, 'jam')
  const made = jam.variantManufacturing?.variants['jam:default']
  assert.equal(made?.bom?.id, 'jam-bom', 'the bill of materials is matched by the variant id')
  assert.equal(made?.bom?.code, 'BOM/JAM')
  assert.equal(made?.bom?.version, 1)
  assert.equal(made?.listed, false)
  assert.equal(jam.variantManufacturing?.canCreate, true)
  assert.equal(jam.variantManufacturing?.canMakeToOrder, true)
  const tea = await contextOf(r.app.client, 'tea')
  assert.deepEqual(tea.variantManufacturing?.variants['tea:default'], { bom: null, listed: true })
  assert.equal(jam.countSetup, null, 'Commerce in KetSuite composes no count function')

  // A service is never made.
  await r.save('product.saveRecord', {
    id: 'ship',
    name: 'Ship',
    defaultCode: 'SHIP',
    type: 'service',
    uomId: 'each',
  })
  assert.equal((await contextOf(r.app.client, 'ship')).variantManufacturing, null)

  // A reader of products who may not read bills of materials gets the page without them, not an error.
  await r.fixture('user.createUser', {
    id: 'reader',
    login: 'reader',
    password: 'test-password',
    name: 'Reader',
    defaultCompanyId: 'acme',
  })
  await r.fixture('user.grantCompany', { id: 'reader-company', userId: 'reader', companyId: 'acme' })
  await r.fixture('user.saveRole', { id: 'reader-role', name: 'Reader' })
  await r.fixture('user.assignRole', { id: 'reader-link', userId: 'reader', roleId: 'reader-role' })
  for (const fnKey of ['product.templateModalContext', 'product.getTemplate'])
    await r.fixture('user.grantFunction', { id: `reader-${fnKey}`, roleId: 'reader-role', fnKey })
  const reader = r.app.client.anonymous()
  await reader.login({ login: 'reader', password: 'test-password' })
  const read = await contextOf(reader, 'jam')
  assert.equal(read.variantManufacturing, null)
})

test('the "Made to order" switch is written by the page save, in its transaction', async (t) => {
  const r = await boot(t)
  await r.save('product.saveRecord', {
    id: 'tea',
    name: 'Tea',
    defaultCode: 'TEA',
    type: 'goods',
    uomId: 'each',
  })
  await r.save('product.saveRecord', {
    id: 'ship',
    name: 'Ship',
    defaultCode: 'SHIP',
    type: 'service',
    uomId: 'each',
  })
  const revision = async () => (await r.call('product.getTemplate', { id: 'tea' })).revisionId
  const listed = async () =>
    ((await r.call('manufacturing.listMakeToOrder', {})) as unknown as Row[]).map((row) =>
      String(row.productId),
    )

  await r.save('product.saveRecord', {
    id: 'tea',
    name: 'Green tea',
    type: 'goods',
    expectedRevisionId: await revision(),
    makeToOrder: { added: ['tea:default'], removed: [] },
  })
  assert.deepEqual(await listed(), ['tea:default'])

  // A refusal names the variant's switch, so its line opens, and leaves nothing of the save written.
  const refused = await r.call('product.saveRecord', {
    id: 'tea',
    name: 'Black tea',
    type: 'goods',
    expectedRevisionId: await revision(),
    makeToOrder: { added: ['ship:default'], removed: ['tea:default'] },
  })
  assert.equal(refused.ok, false)
  assert.equal((refused.errors as Row[])[0]?.field, 'makeToOrder.ship:default')
  assert.deepEqual(await listed(), ['tea:default'], 'the list is as it was')
  const tea = (await r.call('product.getTemplate', { id: 'tea' })) as Row
  assert.equal(tea.name, 'Green tea', 'the template is as it was')

  await r.save('product.saveRecord', {
    id: 'tea',
    name: 'Green tea',
    type: 'goods',
    expectedRevisionId: await revision(),
    makeToOrder: { added: [], removed: ['tea:default'] },
  })
  assert.deepEqual(await listed(), [])
})

test('a role that may save products but not the made-to-order list cannot send the switch', async (t) => {
  const r = await boot(t)
  await r.save('product.saveRecord', {
    id: 'tea',
    name: 'Tea',
    defaultCode: 'TEA',
    type: 'goods',
    uomId: 'each',
  })
  const revision = async () => (await r.call('product.getTemplate', { id: 'tea' })).revisionId
  const listed = async () =>
    ((await r.call('manufacturing.listMakeToOrder', {})) as unknown as Row[]).map((row) =>
      String(row.productId),
    )

  await r.fixture('user.createUser', {
    id: 'editor',
    login: 'editor',
    password: 'test-password',
    name: 'Editor',
    defaultCompanyId: 'acme',
  })
  await r.fixture('user.grantCompany', { id: 'editor-company', userId: 'editor', companyId: 'acme' })
  await r.fixture('user.saveRole', { id: 'editor-role', name: 'Editor' })
  await r.fixture('user.assignRole', { id: 'editor-link', userId: 'editor', roleId: 'editor-role' })
  for (const fnKey of ['product.saveRecord', 'product.saveTemplate', 'product.getTemplate'])
    await r.fixture('user.grantFunction', { id: `editor-${fnKey}`, roleId: 'editor-role', fnKey })
  const editor = r.app.client.anonymous()
  await editor.login({ login: 'editor', password: 'test-password' })

  // The role saves the product itself: the refusal below is the switch's, not the save's.
  const renamed = await editor.call<Row>('product.saveRecord', {
    id: 'tea',
    name: 'Green tea',
    type: 'goods',
    expectedRevisionId: await revision(),
  })
  assert.equal(renamed.value.ok, true)
  const before = await revision()

  // The page sends `makeToOrder` only for a line whose switch it drew (`__drawn`); a role that may not
  // change the list gets no switch, so a request carrying one is refused whole.
  await assert.rejects(
    editor.call<Row>('product.saveRecord', {
      id: 'tea',
      name: 'Black tea',
      type: 'goods',
      expectedRevisionId: before,
      makeToOrder: { added: ['tea:default'], removed: [] },
    }),
    (error: { body?: { code?: string } }) => {
      assert.equal(error.body?.code, 'E_FN_NOT_PERMITTED')
      return true
    },
  )
  assert.deepEqual(await listed(), [], 'the list is as it was')
  const tea = (await r.call('product.getTemplate', { id: 'tea' })) as Row
  assert.equal(tea.name, 'Green tea', 'the template is as it was')
  assert.equal(tea.revisionId, before, 'the save rolled back with its revision')
})

test('a save extension adds its field to the page save and may not take one the save owns', () => {
  const extension = {
    field: 'probe',
    type: 'json?',
    effects: ['write:product.Probe'],
    write: async () => null,
  }
  const extended = productWithRecordSave(productModule, extension)
  const save = extended.functions.saveRecord!
  assert.equal(save.input!.probe, 'json?')
  assert.ok(save.effects!.includes('write:product.Probe'))
  assert.equal(productModule.functions.saveRecord!.input!.probe, undefined, 'the module itself is unchanged')
  // A second wrap keeps the first extension's field.
  const twice = productWithRecordSave(extended, { ...extension, field: 'other' })
  assert.equal(twice.functions.saveRecord!.input!.probe, 'json?')
  assert.equal(twice.functions.saveRecord!.input!.other, 'json?')
  assert.throws(() => productWithRecordSave(productModule, { ...extension, field: 'name' }), /already taken/)
})
