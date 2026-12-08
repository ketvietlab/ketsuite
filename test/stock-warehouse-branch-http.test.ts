import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Row } from '@ketvietlab/ketjs'
import { setup } from './fixtures/sale/commerce.ts'
import { stockConfigurationDefinition } from '../packages/ketsuite/src/modules/stock_backend/modal/configuration-view.tsx'

// D-16 (owner, 25-11-2026): a warehouse belongs to one of its company's branches, set on the warehouse form.
test('a warehouse takes a branch of its own company, keeps it when the form leaves it out, and clears it', async (t) => {
  const r = await setup(t)
  const branchesOf = async (companyId: string) =>
    (await r.fixture('company.listBranches', { companyId }, companyId)) as unknown as Row[]
  const [root] = await branchesOf('acme')
  const [foreign] = await branchesOf('other')
  assert.ok(root && foreign)
  const branchOf = async () =>
    ((await r.call('stock.listWarehouses', {})) as unknown as Row[]).find((row) => row.id === 'wh')
      ?.branchId ?? null
  const fields = { id: 'wh', name: 'Main', code: 'WH' }

  await r.save('stock.saveWarehouse', { ...fields, branchId: root.id })
  assert.equal(await branchOf(), root.id)
  await r.save('stock.saveWarehouse', { ...fields, name: 'Main warehouse' })
  assert.equal(await branchOf(), root.id, 'a save that does not send the branch keeps it')

  const refused = await r.call('stock.saveWarehouse', { ...fields, branchId: foreign.id })
  assert.equal(refused.ok, false)
  assert.deepEqual(
    (refused.errors as Row[]).map((error) => [error.field, error.messageKey]),
    [['branchId', 'stock.error.branch']],
  )
  assert.equal(await branchOf(), root.id, 'another company’s branch is refused and changes nothing')

  // The form offers the company's branches and holds the warehouse's.
  const context = (
    await (await r.app.client.request('/admin/stock/record/warehouse/wh/context?lang=vi')).json()
  ).data
  assert.equal(context.record.branchId, root.id)
  assert.deepEqual(
    (context.choices.branches as Row[]).map((row) => row.id),
    [root.id],
  )

  await r.save('stock.saveWarehouse', { ...fields, branchId: null })
  assert.equal(await branchOf(), null, 'null clears the branch')
})

// f1 (PR #2505): the warehouse form reads its branches with the warehouse rights. Someone who holds the stock
// rights (view and configure) but none of the company's still sees every branch, and saving the form untouched keeps the branch,
// even one that has since closed.
test('a stock configurator without company rights sees the branches and an untouched save keeps the branch', async (t) => {
  const r = await setup(t)
  await r.fixture('company.saveBranch', { id: 'north', companyId: 'acme', code: 'ZN', name: 'North' })
  const [root] = (await r.fixture('company.listBranches', { companyId: 'acme' })) as unknown as Row[]
  assert.ok(root)
  await r.save('stock.saveWarehouse', {
    id: 'wh',
    name: 'Main',
    code: 'WH',
    reservationMethod: 'manual',
    branchId: 'north',
  })

  await r.fixture('user.saveRole', { id: 'keeper', name: 'Stock configurator' })
  const revision = ((await r.call('user.authorizationState', {})) as Row).revision
  await r.save('user.setRoleBundles', {
    roleId: 'keeper',
    bundleKeys: ['stock.view', 'stock.configure'],
    reason: 'f1 regression',
    expectedAuthorizationRevision: revision,
    idempotencyKey: 'keeper-bundles',
  })
  await r.fixture('user.createUser', {
    id: 'keeper',
    login: 'keeper',
    password: 'test-password',
    name: 'Keeper',
    defaultCompanyId: 'acme',
  })
  await r.fixture('user.grantCompany', { id: 'keeper-company', userId: 'keeper', companyId: 'acme' })
  await r.fixture('user.assignRole', { id: 'keeper-role', userId: 'keeper', roleId: 'keeper' })
  const keeper = r.app.client.anonymous()
  await keeper.login({ login: 'keeper', password: 'test-password' })
  await assert.rejects(() => keeper.call('company.listBranches', { companyId: 'acme' }), { status: 403 })

  const formOf = async () => {
    const response = await keeper.get('/admin/stock/record/warehouse/wh/context?lang=vi')
    assert.equal(response.status, 200)
    return ((await response.json()) as { data: Row }).data
  }
  const branchOf = async () =>
    ((await r.call('stock.listWarehouses', {})) as unknown as Row[]).find((row) => row.id === 'wh')
      ?.branchId ?? null
  const save = stockConfigurationDefinition('warehouse').commands!.save!
  /** The form posted as it opened: the picker's select holds the saved branch when it is among the options. */
  const untouched = (data: Row) => {
    const options = (data.choices as { branches: Row[] }).branches.map((row) => String(row.id))
    const form = new FormData()
    for (const [key, value] of Object.entries(data.record as Row))
      if ((typeof value === 'string' && value) || typeof value === 'number') form.set(key, String(value))
    const saved = String((data.record as Row).branchId ?? '')
    form.set('branchId', options.includes(saved) ? saved : '')
    return save.input(form, { id: 'wh', creating: false, data } as never, {}) as Row
  }

  const opened = await formOf()
  assert.deepEqual(
    (opened.choices as { branches: Row[] }).branches.map((row) => String(row.id)).sort(),
    [String(root.id), 'north'].sort(),
  )
  const saved = await keeper.call<Row>('stock.saveWarehouse', {
    ...untouched(opened),
    name: 'Main warehouse',
  })
  assert.notEqual(saved.value.ok, false, JSON.stringify(saved))
  assert.equal(await branchOf(), 'north', 'renaming the warehouse keeps its branch')

  // The branch closes: the form still offers it as the warehouse's, and an untouched save keeps it.
  await r.save('user.archiveBranch', { id: 'north', active: false })
  const closed = await formOf()
  assert.ok((closed.choices as { branches: Row[] }).branches.some((row) => row.id === 'north'))
  const kept = await keeper.call<Row>('stock.saveWarehouse', untouched(closed))
  assert.notEqual(kept.value.ok, false, JSON.stringify(kept))
  assert.equal(await branchOf(), 'north', 'a closed branch the warehouse already has is kept')
  // A closed branch is not given to a warehouse that did not have it.
  await r.save('stock.saveWarehouse', { id: 'wh2', name: 'Second', code: 'W2' })
  const refused = await r.call('stock.saveWarehouse', {
    id: 'wh2',
    name: 'Second',
    code: 'W2',
    branchId: 'north',
  })
  assert.equal(refused.ok, false)
})
