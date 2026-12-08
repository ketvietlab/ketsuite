import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { Row } from '@ketvietlab/ketjs'
import { setup } from './fixtures/sale/commerce.ts'

type Run = Awaited<ReturnType<typeof setup>>

/**
 * A cash fund for `branchId`: the money of an order shipped from one of its warehouses lands there. Saved
 * as the tenant, so a branch the owner's session does not work in can have one too.
 */
async function fundOf(r: Run, branchId: string) {
  const tag = branchId.replace(/[^A-Za-z0-9]+/g, '.')
  const own = (id: string) => `${id}.${tag}`
  for (const [id, accountType] of [
    ['cash', 'asset_cash'],
    ['receivable', 'asset_receivable'],
    ['employee', 'asset_current'],
    ['advance', 'liability_current'],
    ['transit', 'asset_current'],
  ] as const)
    await r.save('account.saveAccount', {
      id: own(id),
      code: own(id),
      name: own(id),
      accountType,
      reconcile: id === 'receivable' || id === 'employee',
    })
  await r.save('account.saveJournal', {
    id: own('cash'),
    name: own('cash'),
    code: `C${tag.slice(0, 3).toUpperCase()}`,
    type: 'cash',
    defaultAccountId: own('cash'),
  })
  const fund = await r.fixture('sale.saveBranchFund', {
    branchId,
    journalId: own('cash'),
    receivableAccountId: own('receivable'),
    employeeAccountId: own('employee'),
    advanceAccountId: own('advance'),
    transitAccountId: own('transit'),
    cashLimit: '100000',
    differenceLimit: '50',
  })
  assert.notEqual(fund.ok, false, JSON.stringify(fund))
  return fund
}

/**
 * D-15=B (owner 25-11-2026): a confirmed order changes the warehouse it ships from before anything left.
 * The old delivery gives back what it held, the new warehouse holds the same goods, in one transaction.
 * The order sells two boxes of twelve: 24 units. `wh` holds 30, `north` 30 and `small` 5, all three of the
 * root branch and its fund (D-14=A/D-16=A). `far` holds 30 for branch `south`, which has a fund of its own;
 * `loose` holds 30 and belongs to no branch.
 */
async function seed(t: TestContext) {
  const r = await setup(t)
  const root = 'root:acme'
  const rootFund = await fundOf(r, root)
  await r.save('company.saveBranch', {
    id: 'south',
    companyId: 'acme',
    code: 'S',
    name: 'South',
    parentId: root,
  })
  await fundOf(r, 'south')
  await r.save('stock.configureProduct', { templateId: 'goods', isStorable: true, tracking: 'none' })
  await r.save('stock.saveLocation', { id: 'count', name: 'Count', usage: 'inventory' })
  await r.save('stock.saveWarehouse', { id: 'north', name: 'North', code: 'NTH', branchId: root })
  await r.save('stock.saveWarehouse', { id: 'small', name: 'Small', code: 'SML', branchId: root })
  await r.save('stock.saveWarehouse', { id: 'far', name: 'Far', code: 'FAR', branchId: 'south' })
  await r.save('stock.saveWarehouse', { id: 'loose', name: 'Loose', code: 'LSE' })
  for (const [locationId, countedQuantity] of [
    ['wh:stock', '30'],
    ['north:stock', '30'],
    ['small:stock', '5'],
    ['far:stock', '30'],
    ['loose:stock', '30'],
  ] as const)
    await r.save('stock.adjustInventory', {
      id: `opening-${locationId}`,
      productId: r.productId,
      locationId,
      inventoryLocationId: 'count',
      countedQuantity,
      productUomId: 'each',
    })
  await r.add()
  await r.save('sale.confirmOrder', { id: 'order' })
  await r.save('stock.confirmPicking', { id: 'order:delivery' })
  await r.save('stock.assignPicking', { id: 'order:delivery' })
  const reserved = async (locationId: string) => {
    const quants = (await r.call('stock.listQuants', {
      productId: r.productId,
      locationId,
    })) as unknown as Row[]
    return quants.reduce((sum, row) => sum + Number(row.reservedQuantity), 0)
  }
  const held = async () => ({
    wh: await reserved('wh:stock'),
    north: await reserved('north:stock'),
    small: await reserved('small:stock'),
    far: await reserved('far:stock'),
    loose: await reserved('loose:stock'),
  })
  const order = async () => (await r.call('sale.getOrder', { id: 'order' })) as Row
  const code = (result: Row) => ((result.errors as Row[] | undefined)?.[0] as Row | undefined)?.messageKey
  const delivery = async () => {
    const picking = (await r.call('stock.getPicking', { id: 'order:delivery' })) as Row
    return [picking.state, ...(picking.moves as Row[]).map((move) => move.state)]
  }
  /** Asked to move, the order stays where it was: same warehouse and revision, same hold, same delivery. */
  const refusedAs = async (key: string, move: () => Promise<Row>) => {
    const before = [await held(), await order(), await delivery()] as const
    const refused = await move()
    assert.equal(refused.ok, false, JSON.stringify(refused))
    assert.equal(code(refused), key, JSON.stringify(refused))
    assert.deepEqual(await held(), before[0], key)
    const after = await order()
    assert.deepEqual([after.warehouseId, after.revision], [before[1].warehouseId, before[1].revision], key)
    assert.deepEqual(await delivery(), before[2], key)
  }
  return { ...r, rootFund, held, order, code, delivery, refusedAs }
}

const nothingHeld = { wh: 0, north: 0, small: 0, far: 0, loose: 0 }
const heldAtWh = { ...nothingHeld, wh: 24 }

test('D-15 a confirmed order moves to another warehouse: the old one gives back, the new one holds every unit', async (t) => {
  const r = await seed(t)
  assert.deepEqual(await r.held(), heldAtWh)
  const before = await r.order()
  const moved = await r.call('sale.changeOrderWarehouse', {
    id: 'order',
    warehouseId: 'north',
    expectedRevision: Number(before.revision),
  })
  assert.equal(moved.ok, true, JSON.stringify(moved))
  assert.equal(moved.warehouseId, 'north')
  assert.deepEqual(await r.held(), { ...nothingHeld, north: 24 })
  const after = await r.order()
  assert.equal(after.warehouseId, 'north')
  assert.equal(Number(after.revision), Number(before.revision) + 1)
  const old = (await r.call('stock.getPicking', { id: 'order:delivery' })) as Row
  assert.equal(old.state, 'cancel')
  assert.ok((old.moves as Row[]).every((move) => move.state === 'cancel'))
  const fresh = (await r.call('stock.getPicking', { id: String(moved.pickingId) })) as Row
  assert.equal(fresh.state, 'assigned')
  assert.equal(fresh.pickingTypeId, 'north:outgoing')
  assert.deepEqual(
    (fresh.moves as Row[]).map((move) => [Number(move.productUomQty), move.state]),
    [[24, 'assigned']],
  )
  // Still the order's delivery: cancelling the order gives the new warehouse's goods back.
  await r.save('sale.cancelOrder', { id: 'order' })
  assert.deepEqual(await r.held(), nothingHeld)
})

test('D-15 every refusal changes nothing: same, unknown or short warehouse, stale revision, cancelled order', async (t) => {
  const r = await seed(t)
  const revision = Number((await r.order()).revision)
  for (const [input, key] of [
    [{ warehouseId: 'wh' }, 'sale.error.sameWarehouse'],
    [{ warehouseId: 'nowhere' }, 'sale.error.warehouseNotFound'],
    [{ warehouseId: 'north', expectedRevision: revision + 5 }, 'sale.error.orderChanged'],
    [{ warehouseId: 'small' }, 'sale.error.warehouseShort'],
  ] as const) {
    const refused = await r.call('sale.changeOrderWarehouse', { id: 'order', ...input })
    assert.equal(refused.ok, false, JSON.stringify(input))
    assert.equal(r.code(refused), key, JSON.stringify(refused))
    assert.deepEqual(await r.held(), heldAtWh, key)
    const order = await r.order()
    assert.deepEqual([order.warehouseId, Number(order.revision)], ['wh', revision], key)
    assert.equal(((await r.call('stock.getPicking', { id: 'order:delivery' })) as Row).state, 'assigned', key)
  }
  // The short warehouse says what it misses, per product.
  const short = await r.call('sale.changeOrderWarehouse', { id: 'order', warehouseId: 'small' })
  assert.deepEqual(short.shortages, [{ productId: r.productId, requested: '24', missing: '19' }])

  await r.save('sale.cancelOrder', { id: 'order' })
  const closed = await r.call('sale.changeOrderWarehouse', { id: 'order', warehouseId: 'north' })
  assert.equal(r.code(closed), 'sale.error.orderClosed')
  assert.equal((await r.order()).warehouseId, 'wh')
})

test('D-15 the change is idempotent under its key: a replay answers the same and moves nothing again', async (t) => {
  const r = await seed(t)
  const send = async () => {
    const response = await r.app.client.request('/_ket/fn/sale.changeOrderWarehouse', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': 'move-to-north-1' },
      body: JSON.stringify({ id: 'order', warehouseId: 'north' }),
    })
    assert.equal(response.status, 200)
    const answer = (await response.json()) as Row
    return (answer.value ?? answer) as Row
  }
  const first = await send()
  assert.equal(first.ok, true, JSON.stringify(first))
  const again = await send()
  assert.deepEqual(again, first)
  assert.deepEqual(await r.held(), { ...nothingHeld, north: 24 })
  assert.equal((await r.order()).warehouseId, 'north')
})

test('D-15 a quotation only changes the warehouse its delivery will open in', async (t) => {
  const r = await setup(t)
  await fundOf(r, 'root:acme')
  await r.save('stock.saveWarehouse', { id: 'north', name: 'North', code: 'NTH', branchId: 'root:acme' })
  await r.add()
  const moved = await r.call('sale.changeOrderWarehouse', { id: 'order', warehouseId: 'north' })
  assert.equal(moved.ok, true, JSON.stringify(moved))
  assert.equal(moved.pickingId, null)
  await r.save('sale.confirmOrder', { id: 'order' })
  const delivery = (await r.call('stock.getPicking', { id: 'order:delivery' })) as Row
  assert.equal(delivery.pickingTypeId, 'north:outgoing')
})

test('D-15 over HTTP, Sale itself refuses a warehouse of a branch the caller does not work in, or of no branch', async (t) => {
  const r = await seed(t)
  // A sales representative of the root branch only, as the tenant's job roles install it.
  await r.app.fixture.call(
    'user.syncRoleTemplates',
    {},
    { actor: 'system:role-templates', scope: { company: 'acme', branches: null } },
  )
  await r.fixture('user.createUser', {
    id: 'clerk',
    login: 'clerk',
    password: 'test-password',
    name: 'Clerk',
    defaultCompanyId: 'acme',
  })
  await r.fixture('user.grantCompany', { id: 'clerk-company', userId: 'clerk', companyId: 'acme' })
  await r.fixture('user.assignRole', {
    id: 'clerk-role',
    userId: 'clerk',
    roleId: 'commerce.sales-representative',
  })
  const clerk = r.app.client.anonymous()
  await clerk.login({ login: 'clerk', password: 'test-password' })
  const send = async (key: string, warehouseId: string) => {
    const response = await clerk.request('/_ket/fn/sale.changeOrderWarehouse', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': key },
      body: JSON.stringify({ id: 'order', warehouseId }),
    })
    assert.equal(response.status, 200, `${key}: ${response.status}`)
    const answer = (await response.json()) as Row
    return (answer.value ?? answer) as Row
  }
  assert.deepEqual(await r.held(), heldAtWh)
  // South's warehouse answers as an unknown one: the clerk does not learn it exists.
  await r.refusedAs('sale.error.warehouseNotFound', () => send('clerk-far-1', 'far'))
  // A warehouse of no branch has no fund to take the order's money, whoever asks.
  await r.refusedAs('sale.error.fundMissing', () => send('clerk-loose-1', 'loose'))
  await r.refusedAs('sale.error.fundMissing', () =>
    r.call('sale.changeOrderWarehouse', { id: 'order', warehouseId: 'loose' }),
  )
  // The clerk's own branch is open to them.
  const moved = await send('clerk-north-1', 'north')
  assert.equal(moved.ok, true, JSON.stringify(moved))
  assert.deepEqual(await r.held(), { ...nothingHeld, north: 24 })
})

test('D-15 a delivery with goods picked, or with a parcel booked, keeps its warehouse', async (t) => {
  const picked = await seed(t)
  const move = ((await picked.call('stock.getPicking', { id: 'order:delivery' })).moves as Row[])[0]!
  // The line that holds the 24 units is ticked as picked: the goods are off the shelf.
  const [line] = (await picked.app.adapter!.all(
    `SELECT id FROM stock_move_line WHERE "moveId" = '${String(move.id)}'`,
  )) as Row[]
  await picked.save('stock.saveMoveLine', { id: line!.id, moveId: move.id, quantity: '24', picked: true })
  await picked.refusedAs('sale.error.deliveryStarted', () =>
    picked.call('sale.changeOrderWarehouse', { id: 'order', warehouseId: 'north' }),
  )
  assert.equal(((await picked.order()) as Row).warehouseId, 'wh')

  const booked = await seed(t)
  await booked.save('stock.saveCarrier', {
    id: 'ghn',
    code: 'GHN',
    name: 'GHN',
    baseFee: '20000',
    extraKgFee: '5000',
    codFeeRate: '1.5',
  })
  // The parcel takes the buyer's delivery address, which names the province and commune booking needs.
  await booked.fixture('address.installCatalog', { countryCode: 'VN' })
  await booked.save('partner.saveAddress', {
    id: 'buyer-delivery',
    partnerId: 'buyer',
    use: 'delivery',
    countryId: 'VN',
    divisionId: 'VN:2025-07-01:70101063',
    street1: '7 Market Street',
    isDefault: true,
  })
  await booked.save('stock.createShipment', { id: 'parcel', pickingId: 'order:delivery' })
  await booked.save('stock.saveShipment', {
    id: 'parcel',
    carrierId: 'ghn',
    recipientName: 'Buyer',
    recipientPhone: '0987654321',
  })
  await booked.save('stock.bookShipment', { id: 'parcel', weight: '1' })
  assert.equal((await booked.call('stock.getShipment', { id: 'parcel' })).state, 'booked')
  await booked.refusedAs('sale.error.deliveryStarted', () =>
    booked.call('sale.changeOrderWarehouse', { id: 'order', warehouseId: 'north' }),
  )
  assert.deepEqual(await booked.held(), heldAtWh)
})

test('D-15 money collected into the root fund refuses a warehouse of another branch, not one of its own', async (t) => {
  const r = await seed(t)
  // The owner works in South too, so its warehouse is theirs to see: only the money stands in the way.
  await r.fixture('user.grantBranch', { id: 'owner-south', userId: 'owner', branchId: 'south' })
  await r.app.client.login({ login: 'owner', password: 'test-password' })
  await r.save('sale.collectOrderPayment', {
    id: 'up-front',
    orderId: 'order',
    fundId: r.rootFund.id,
    method: 'cash',
    amount: '100',
  })
  await r.refusedAs('sale.error.collectedOtherBranch', () =>
    r.call('sale.changeOrderWarehouse', { id: 'order', warehouseId: 'far' }),
  )
  assert.deepEqual(await r.held(), heldAtWh)
  const moved = await r.call('sale.changeOrderWarehouse', { id: 'order', warehouseId: 'north' })
  assert.equal(moved.ok, true, JSON.stringify(moved))
  assert.deepEqual(await r.held(), { ...nothingHeld, north: 24 })
})
