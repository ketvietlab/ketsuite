import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Row } from '@ketvietlab/ketjs'
import { boot } from './fixtures/sale/commerce.ts'

type Context = { data: { permissions: Record<string, boolean> } } | null
const units = async (call: Awaited<ReturnType<typeof boot>>['call']) =>
  (await call('uom.listUnits', {})) as unknown as Row[]

test('Commerce product page creates a missing unit in its picker and leaves existing units to the units screen', async (t) => {
  const { call, save } = await boot(t)
  const context = async () => (await call('product.templateModalContext', {})) as unknown as Context
  assert.equal((await context())!.data.permissions.listUoms, true)
  assert.equal((await context())!.data.permissions.createUom, true)
  // A typed name becomes a reference unit the product can be saved with at once.
  assert.deepEqual(await call('uom.createUnit', { id: 'bottle', name: '  Chai  ', lang: 'vi' }), {
    id: 'bottle',
    name: 'Chai',
  })
  const bottle = (await units(call)).find((row) => row.id === 'bottle')!
  assert.equal(bottle.relativeUomId, null)
  assert.equal(Number(bottle.relativeFactor), 1)
  assert.equal(bottle.parentPath, 'bottle/')
  // The picker searches with `search` and `limit`.
  assert.deepEqual(
    ((await call('uom.listUnits', { search: 'cha', limit: 5 })) as unknown as Row[]).map((row) => row.id),
    ['bottle'],
  )
  await save('product.saveRecord', {
    id: 'serum',
    name: 'Serum',
    defaultCode: 'SERUM',
    type: 'goods',
    uomId: 'bottle',
  })
  assert.equal((await call('product.getTemplate', { id: 'serum' })).uomId, 'bottle')
  // A refusal reaches the picker as a message in the reader's language, and nothing is written.
  const refused = async (input: Row, message: string) => {
    const before = await units(call)
    await assert.rejects(
      () => call('uom.createUnit', input),
      (error: { status: number; body: { message: string } }) => {
        assert.equal(error.status, 400)
        assert.equal(error.body.message, message)
        return true
      },
    )
    assert.deepEqual(await units(call), before)
  }
  await refused({ id: 'dup', name: 'CHAI', lang: 'vi' }, 'Đã có đơn vị mang tên này.')
  await refused({ id: 'dup', name: 'each', lang: 'en' }, 'Another unit already has this name.')
  await refused({ id: 'blank', name: '   ', lang: 'en' }, 'Enter the unit’s name.')
  await refused({ id: 'long', name: 'x'.repeat(21), lang: 'vi' }, 'Tên đơn vị tối đa 20 ký tự.')
  assert.equal((await call('uom.createUnit', { id: 'twenty', name: 'x'.repeat(20) })).id, 'twenty')
  // The picker's Edit command posts an existing id: a unit that exists changes on the units
  // screen only, so its conversion and the rules for a unit in use stay where they are kept.
  await save('uom.saveUnit', { id: 'box', name: 'Hộp', relativeUomId: 'bottle', relativeFactor: '6' })
  await refused({ id: 'box', name: 'Hộp 6', lang: 'vi' }, 'Sửa đơn vị đã có ở màn Đơn vị tính.')
  await refused(
    { id: 'bottle', name: 'Bottle', lang: 'en' },
    'Change an existing unit on the Units of measure screen.',
  )
  const box = (await units(call)).find((row) => row.id === 'box')!
  assert.equal(box.name, 'Hộp')
  assert.equal(box.relativeUomId, 'bottle')
  assert.equal(Number(box.relativeFactor), 6)
})

test('Commerce offers and accepts unit creation only to whoever may configure units', async (t) => {
  const { app, fixture } = await boot(t)
  assert.equal(
    (await app.fixture.call<Row>('user.syncRoleTemplates', {}, { actor: 'system:role-templates' })).value.ok,
    true,
  )
  for (const [id, roleId, creates] of [
    ['admin', 'commerce.company-administrator', true],
    ['manager', 'commerce.sales-manager', false],
    ['reader', 'commerce.sales-representative', false],
  ] as const) {
    await fixture('user.createUser', {
      id,
      login: id,
      password: 'test-password',
      name: id,
      defaultCompanyId: 'acme',
    })
    await fixture('user.grantCompany', { id: `${id}-company`, userId: id, companyId: 'acme' })
    await fixture('user.assignRole', { id: `${id}-role`, userId: id, roleId })
    const client = app.client.anonymous()
    await client.login({ login: id, password: 'test-password' })
    const page = (await client.call<Context>('product.templateModalContext', {})).value
    assert.equal(page?.data.permissions.createUom === true, creates, `${roleId} sees the create command`)
    if (creates)
      assert.equal(
        (await client.call<Row>('uom.createUnit', { id: `${id}-unit`, name: `By ${id}` })).value.id,
        `${id}-unit`,
      )
    else
      await assert.rejects(() => client.call('uom.createUnit', { id: `${id}-unit`, name: `By ${id}` }), {
        status: 403,
      })
  }
})
