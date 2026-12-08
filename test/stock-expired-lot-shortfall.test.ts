import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { sqliteStore } from '@ketvietlab/ketjs'
import type { Row } from '@ketvietlab/ketjs'
import { postgresAdapter } from '@ketvietlab/ketjs-postgres'
import { createCommerceDeployment } from '../packages/ketsuite/src/deployment.ts'
import { createCommerceTestDeployment } from './commerce-test-deployment.ts'

/**
 * K58 (#1725, D-4 = c): when a transfer could not hold its stock, Stock says whether what is left
 * under the source sits only in lots past their expiry or removal date. It reads within the company
 * and never reserves or issues the out-of-date lot; a shortfall the expired lots do not fully cover
 * (or that has no lot at all) is an ordinary one.
 */

async function stocked(t: TestContext) {
  const deployment = createCommerceDeployment(async (config) => {
    if (!config.databaseUrl) return sqliteStore(config)
    const adapter = postgresAdapter(config.databaseUrl)
    await adapter.open()
    return adapter
  })
  const app = await createCommerceTestDeployment(deployment, { worker: false })
  t.after(() => app.close())
  const fixture = async (fn: string, input: Row, company = 'acme') =>
    (await app.fixture.call<Row>(fn, input, { scope: { company, branches: null } })).value
  for (const id of ['acme', 'other']) {
    await fixture('partner.savePartner', { id: `${id}-party`, kind: 'company', name: id })
    await fixture('company.saveCompany', { id, partnerId: `${id}-party`, currency: 'VND' })
  }
  await fixture('user.createUser', {
    id: 'owner',
    login: 'owner',
    password: 'test-password',
    name: 'Owner',
    defaultCompanyId: 'acme',
    superuser: true,
  })
  await fixture('user.grantCompany', { id: 'owner-acme', userId: 'owner', companyId: 'acme' })
  await app.client.login({ login: 'owner', password: 'test-password' })
  const save = async (fn: string, input: Row) => {
    const result = (await app.client.call<Row>(fn, input)).value
    assert.notEqual(result.ok, false, JSON.stringify(result))
    return result
  }
  await save('uom.saveUnit', { id: 'each', name: 'Each', relativeFactor: '1' })
  await save('stock.saveWarehouse', { id: 'wh', name: 'Warehouse', code: 'WH' })
  await save('stock.saveLocation', { id: 'adjustment', name: 'Adjustment', usage: 'inventory' })
  await save('stock.saveLocation', { id: 'customer', name: 'Customer', usage: 'customer' })
  await save('stock.savePickingType', {
    id: 'out',
    name: 'Delivery',
    code: 'outgoing',
    defaultLocationSrcId: 'wh:stock',
    defaultLocationDestId: 'customer',
  })
  for (const [id, tracking] of [
    ['goods', 'lot'],
    ['plain', 'none'],
  ] as const)
    await save('product.saveRecord', {
      id,
      name: id,
      type: 'goods',
      defaultCode: id.toUpperCase(),
      uomId: 'each',
      isStorable: true,
      tracking,
    })
  const count = async (id: string, productId: string, countedQuantity: string, lotId?: string) =>
    save('stock.adjustInventory', {
      id: `count-${id}`,
      productId,
      locationId: 'wh:stock',
      inventoryLocationId: 'adjustment',
      countedQuantity,
      productUomId: 'each',
      ...(lotId ? { lotId } : {}),
    })
  const lot = async (id: string, quantity: string, dates: Row) => {
    await save('stock.createLot', { id, productId: 'goods:default', name: id, ...dates })
    await count(id, 'goods:default', quantity, id)
  }
  const why = async (lines: Row[], company = 'acme') =>
    fixture('stock.expiredLotShortfall', { lines }, company) as Promise<{
      expiredOnly: boolean
      lines: Row[]
    }>
  const quants = async (lotId: string) =>
    app.adapter!.all(`SELECT quantity, "reservedQuantity" FROM stock_quant WHERE "lotId" = '${lotId}'`)
  return { app, save, count, lot, why, quants }
}

const short = (productId: string, quantity: number) => ({ productId, locationId: 'wh:stock', quantity })

test('K58 a shortfall covered only by lots past their dates is named, lot by lot, and those lots stay unreserved', async (t) => {
  const { app, save, lot, why, quants } = await stocked(t)
  await lot('removed', '3', { expirationDate: '2031-08-01T00:00:00Z', removalDate: '2000-01-01T00:00:00Z' })
  await lot('expired', '2', { expirationDate: '2001-01-01T00:00:00Z' })
  await save('stock.createPicking', { id: 'pick-sale', name: 'sale', pickingTypeId: 'out' })
  await save('stock.addMove', {
    id: 'sale',
    name: 'sale',
    pickingId: 'pick-sale',
    productId: 'goods:default',
    productUomId: 'each',
    productUomQty: '4',
  })
  await save('stock.confirmPicking', { id: 'pick-sale' })
  await save('stock.reserveMove', { id: 'sale' })
  assert.equal(
    (await app.adapter!.all(`SELECT * FROM stock_move_line WHERE "moveId" = 'sale'`)).length,
    0,
    'reservation never takes an out-of-date lot',
  )

  const result = await why([short('goods:default', 4)])
  assert.equal(result.expiredOnly, true, JSON.stringify(result))
  assert.equal(result.lines.length, 1)
  const [line] = result.lines
  assert.equal(Number(line!.missing), 4)
  assert.equal(Number(line!.expired), 5)
  assert.equal(line!.covered, true)
  assert.deepEqual(
    (line!.lots as Row[]).map((entry) => [entry.lotId, Number(entry.quantity)]),
    [
      ['removed', 3],
      ['expired', 2],
    ],
    'lots come earliest removal first',
  )
  for (const id of ['removed', 'expired'])
    assert.ok(
      (await quants(id)).every((row) => Number(row.reservedQuantity) === 0),
      id,
    )
})

test('K58 a mixed shortfall, a product without lots or no stock at all is an ordinary shortage', async (t) => {
  const { count, lot, why } = await stocked(t)
  await lot('expired', '2', { expirationDate: '2001-01-01T00:00:00Z' })
  await count('plain', 'plain:default', '0')

  const mixed = await why([short('goods:default', 5)])
  assert.equal(mixed.expiredOnly, false, 'expired lots cover only part of the shortfall')
  assert.equal(mixed.lines[0]!.covered, false)
  assert.equal(Number(mixed.lines[0]!.expired), 2)

  const twoLines = await why([short('goods:default', 2), short('plain:default', 1)])
  assert.equal(twoLines.expiredOnly, false, 'one line short of goods makes the whole shortfall ordinary')
  assert.deepEqual(
    twoLines.lines.map((entry) => entry.covered),
    [true, false],
  )

  assert.equal((await why([])).expiredOnly, false)
  assert.equal((await why([short('goods:default', 0)])).expiredOnly, false)
})

test('K58 valid and quarantined lots are not counted as out of date', async (t) => {
  const { lot, why } = await stocked(t)
  await lot('fresh', '9', { expirationDate: '2099-01-01T00:00:00Z' })
  await lot('held', '9', {
    expirationDate: '2001-01-01T00:00:00Z',
    quarantined: true,
    reason: 'Quality inspection',
  })
  const result = await why([short('goods:default', 1)])
  assert.equal(result.expiredOnly, false, JSON.stringify(result))
  assert.equal(Number(result.lines[0]!.expired), 0)
  assert.deepEqual(result.lines[0]!.lots, [])
})

test('K58 another company never sees the out-of-date lots', async (t) => {
  const { lot, why } = await stocked(t)
  await lot('expired', '5', { expirationDate: '2001-01-01T00:00:00Z' })
  assert.equal((await why([short('goods:default', 1)])).expiredOnly, true)
  const other = await why([short('goods:default', 1)], 'other')
  assert.equal(other.expiredOnly, false)
  assert.equal(Number(other.lines[0]!.expired), 0)
})
