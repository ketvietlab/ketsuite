import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { compose, migrateOne, schemaFromManifest, tableNameFor, type Row } from '@ketvietlab/ketjs'
import { boot } from './fixtures/sale/commerce.ts'

async function seed(t: TestContext) {
  const r = await boot(t)
  await r.save('stock.saveWarehouse', { id: 'wh', name: 'Warehouse', code: 'WH' })
  await r.save('product.saveRecord', {
    id: 'goods',
    name: 'Goods',
    type: 'goods',
    defaultCode: 'GOODS',
    uomId: 'each',
    purchaseOk: true,
    isStorable: true,
  })
  for (const id of ['east', 'lotus', 'unrelated'])
    await r.save('partner.savePartner', { id, name: id, kind: 'company' })
  for (const [id, partnerId, minQty, price, delay, sequence] of [
    ['first', 'east', '500', '17200', 10, 1],
    ['second', 'lotus', '100', '18000', 5, 2],
  ])
    await r.save('purchase.saveSupplierInfo', {
      id,
      partnerId,
      productTemplateId: 'goods',
      productUomId: 'each',
      minQty,
      price,
      delay,
      sequence,
    })
  const point: Row = {
    id: 'point',
    productId: 'goods:default',
    warehouseId: 'wh',
    locationId: 'wh:stock',
    trigger: 'manual',
    minQuantity: '100',
    maxQuantity: '200',
    replenishmentUomId: 'each',
    source: 'supplier',
    vendorId: null,
    leadDays: null,
  }
  const save = (patch: Row = {}) => r.save('stock.saveOrderpoint', { ...point, ...patch })
  const run = (moveId: string, id = 'point') => r.call('stock.runOrderpoint', { id, moveId })
  const plan = () => r.call('stock.getOrderpointSupply', { id: 'point' })
  const order = (id: unknown) => r.call('purchase.getOrder', { id })
  const orders = async () => (await r.call('purchase.listOrders', {})) as unknown as Row[]
  return { ...r, point, savePoint: save, run, plan, order, orders }
}

test('#1737 automatic supplier selection drafts one request for quotation per vendor, at the vendor price', async (t) => {
  const r = await seed(t)
  await r.savePoint()
  const initial = await r.plan()
  // The look-ahead is the first supplier's; the supplier named is the one the run orders from:
  // 200 falls short of east's 500 and reaches lotus's 100 (P49).
  assert.equal(initial.leadDays, 10)
  assert.equal((initial.selected as Row).partnerId, 'lotus')
  assert.equal(initial.quantity, 200)
  const first = await r.run('first-run')
  assert.equal(first.ok, true)
  assert.equal(first.method, 'purchase')
  assert.equal(first.pickingId, undefined)
  // No receipt yet: the request is the buyer's to price, send and confirm.
  assert.equal(((await r.call('stock.listPickings', {})) as unknown as Row[]).length, 0)
  let rfq = await r.order(first.orderId)
  assert.deepEqual([rfq.partnerId, rfq.state, rfq.locationDestId], ['lotus', 'draft', 'wh:stock'])
  const [line] = rfq.lines as Row[]
  assert.deepEqual(
    [line!.id, line!.productQty, line!.productUomId, line!.priceUnit, line!.orderpointId],
    ['first-run', '200', 'each', '18000', 'point'],
  )
  // Five days from now, lotus's lead time.
  const planned = Date.parse(String(rfq.datePlanned)) - Date.now()
  assert.ok(planned > 4.9 * 86_400_000 && planned < 5.1 * 86_400_000)
  assert.equal((await r.plan()).onOrder, 200)
  assert.equal((await r.run('covered-run')).quantity, '0')
  await r.savePoint({ minQuantity: '1100', maxQuantity: '1200' })
  const second = await r.run('second-run')
  assert.equal(second.quantity, '1000')
  assert.notEqual(second.orderId, first.orderId)
  rfq = await r.order(second.orderId)
  assert.deepEqual([rfq.partnerId, (rfq.lines as Row[])[0]!.priceUnit], ['east', '17200'])
  await r.savePoint({ vendorId: 'lotus', minQuantity: '1400', maxQuantity: '1500' })
  assert.equal((await r.plan()).leadDays, 5)
  const third = await r.run('third-run')
  assert.equal(third.orderId, first.orderId)
  assert.equal(((await r.order(first.orderId)).lines as Row[]).length, 2)
  // A retried run answers what it asked for and adds nothing.
  assert.deepEqual(await r.run('third-run'), {
    ok: true,
    quantity: '300',
    moveIds: [],
    orderId: first.orderId,
    method: 'existing',
  })
  assert.equal(((await r.order(first.orderId)).lines as Row[]).length, 2)
  // A request sent to the vendor is still on order, but the next run starts another.
  await r.save('purchase.sendRfq', { id: first.orderId })
  assert.equal((await r.plan()).onOrder, 1500)
  await r.savePoint({ vendorId: 'lotus', minQuantity: '1600', maxQuantity: '1700' })
  const fourth = await r.run('fourth-run')
  assert.notEqual(fourth.orderId, first.orderId)
  assert.equal((await r.order(fourth.orderId)).partnerId, 'lotus')
  // A cancelled request is no longer on order.
  await r.save('purchase.cancelOrder', { id: fourth.orderId })
  assert.equal((await r.plan()).onOrder, 1500)
  await r.savePoint({ vendorId: 'lotus', leadDays: 3 })
  assert.equal((await r.plan()).leadDays, 3)
  const rejected = await r.call('stock.saveOrderpoint', { ...r.point, vendorId: 'unrelated' })
  assert.equal(rejected.ok, false)
  assert.equal((await r.plan()).leadDays, 3)
  assert.equal(
    (await r.call('stock.saveOrderpoint', { ...r.point, source: 'route', leadDays: null })).ok,
    false,
  )
})

test('#1737 the purchase overview lists what the rule asked for, under the receiving warehouse', async (t) => {
  const r = await seed(t)
  await r.savePoint()
  const run = await r.run('overview-run')
  const rfq = await r.order(run.orderId)
  const html = (await (await r.app.client.request('/admin/purchase?lang=vi')).text()).replace(
    /<!--k\[?-->/g,
    '',
  )
  const section = html.slice(html.indexOf('Nhu cầu bổ sung từ kho'))
  assert.match(section, new RegExp(`${String(rfq.name)}[\\s\\S]*?lotus[\\s\\S]*?Warehouse[\\s\\S]*?RFQ`))
  assert.match(html, /id="purchase-overview-help"/)
  // Confirmed, it is the warehouse's receipt and leaves the demands.
  await r.save('purchase.confirmOrder', { id: run.orderId })
  const after = (await (await r.app.client.request('/admin/purchase?lang=vi')).text()).replace(
    /<!--k\[?-->/g,
    '',
  )
  assert.doesNotMatch(after.slice(after.indexOf('Nhu cầu bổ sung từ kho')), new RegExp(String(rfq.name)))
})

test('P50 #1737 warehouse lock prevents duplicate requests and cross-company mutation', async (t) => {
  const r = await seed(t)
  await r.savePoint()
  const results = await Promise.all([r.run('race-a'), r.run('race-b')])
  assert.equal(results.filter((row) => row.quantity === '200').length, 1)
  assert.equal(results.filter((row) => row.quantity === '0').length, 1)
  assert.equal((await r.orders()).length, 1)
  const foreign = await r.fixture('stock.runOrderpoint', { id: 'point', moveId: 'foreign' }, 'other')
  assert.equal(foreign.ok, false)
  assert.equal((await r.plan()).onOrder, 200)
  assert.equal((await r.call('stock.saveOrderpoint', { ...r.point, leadDays: 366 })).ok, false)
  assert.equal((await r.call('stock.saveOrderpoint', { ...r.point, minQuantity: '-1' })).ok, false)
})

test('P50 lead horizon counts committed demand, ignores later demand and rounds supplier units', async (t) => {
  const r = await seed(t)
  await r.save('uom.saveUnit', { id: 'box', name: 'Box', relativeUomId: 'each', relativeFactor: '12' })
  const types = (await r.call('stock.listPickingTypes', {})) as unknown as Row[]
  const outgoing = types.find((row) => row.code === 'outgoing')!
  for (const [id, days, quantity] of [
    ['soon', 2, '24'],
    ['later', 20, '1200'],
  ] as const) {
    await r.save('stock.createPicking', {
      id,
      name: id,
      pickingTypeId: outgoing.id,
      scheduledDate: new Date(Date.now() + days * 86400000).toISOString(),
    })
    await r.save('stock.addMove', {
      id: id + '-move',
      name: id,
      pickingId: id,
      productId: 'goods:default',
      productUomId: 'each',
      productUomQty: quantity,
    })
    await r.save('stock.confirmPicking', { id })
  }
  await r.savePoint({ minQuantity: '10', maxQuantity: '101', replenishmentUomId: 'box' })
  const plan = await r.plan()
  assert.equal(plan.outgoing, 24)
  assert.equal(plan.quantity, 10.417)
  const run = await r.run('boxes')
  assert.equal(run.ok, true)
  assert.equal((await r.run('boxes')).quantity, run.quantity)
  const rfq = await r.order(run.orderId)
  assert.equal(rfq.partnerId, 'lotus')
  // Asked for in the rule's unit, and counted on order in the product's.
  const line = (rfq.lines as Row[])[0]!
  assert.deepEqual([line.productUomId, line.productQty], ['box', '10.417'])
  assert.equal(Math.round(Number((await r.plan()).onOrder) * 1000) / 1000, 125.004)
})

test('P50 legacy route orderpoints retain their move contract and supplier choices never expose price', async (t) => {
  const r = await seed(t)
  await r.save('stock.saveRoute', { id: 'buy', name: 'Buy' })
  const types = (await r.call('stock.listPickingTypes', {})) as unknown as Row[]
  const incoming = types.find((row) => row.code === 'incoming')!
  await r.save('stock.saveRule', {
    id: 'buy-rule',
    name: 'Buy rule',
    routeId: 'buy',
    action: 'pull',
    locationSrcId: incoming.defaultLocationSrcId,
    locationDestId: 'wh:stock',
    pickingTypeId: incoming.id,
    procureMethod: 'make_to_order',
  })
  const { source: _source, vendorId: _vendor, leadDays: _days, ...legacy } = r.point
  await r.save('stock.saveOrderpoint', { ...legacy, routeId: 'buy' })
  const result = await r.run('route-run')
  assert.deepEqual(result, { ok: true, moveIds: ['route-run'], method: 'make_to_order', quantity: '200' })
  const options = await r.call('stock.getOrderpointSupply', { productId: 'goods:default' })
  assert.doesNotMatch(JSON.stringify(options), /17200|18000|price|discount/)
})

test('P50 supplier choices keep a price through its last day in the company calendar', async (t) => {
  const r = await seed(t)
  // The price form saves days; a price saved for today alone is in force all day in Asia/Ho_Chi_Minh.
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
  const supplier = (id: string, partnerId: string, dates: Row) =>
    r.save('purchase.saveSupplierInfo', {
      id,
      partnerId,
      productTemplateId: 'goods',
      productUomId: 'each',
      price: '17200',
      sequence: 1,
      ...dates,
    })
  await supplier('first', 'east', { dateStart: today, dateEnd: today })
  await supplier('second', 'lotus', { dateStart: '2020-01-01', dateEnd: '2020-12-31' })
  const supply = (await r.call('stock.getOrderpointSupply', { productId: 'goods:default' })) as {
    options: Row[]
  }
  assert.deepEqual(
    supply.options.map((option) => option.partnerId),
    ['east'],
  )
})

test('P50 collection sends a bounded page, preserves compound filters and exposes no costs', async (t) => {
  const r = await seed(t)
  await r.savePoint()
  await r.save('stock.saveLocation', {
    id: 'second-location',
    name: 'Second location',
    usage: 'internal',
    warehouseId: 'wh',
  })
  await r.savePoint({
    id: 'second-point',
    locationId: 'second-location',
    trigger: 'auto',
    minQuantity: '300',
    maxQuantity: '600',
    vendorId: 'lotus',
  })
  const read = async (href: string, pageSize = 1) => {
    const response = await r.app.client.request('/admin/stock/replenishment/data?lang=en', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ href, pageSize }),
    })
    assert.equal(response.status, 200)
    return (await response.json()).value
  }
  const first = await read('/admin/stock/replenishment?lang=en')
  assert.equal(first.total, 2)
  assert.equal(first.rows.length, 1)
  assert.equal(first.rows[0].sourceName, first.rows[0].id === 'point' ? 'east' : 'lotus')
  assert.equal(first.rows[0].leadDays, first.rows[0].id === 'point' ? '10' : '5')
  assert.equal(first.rows[0].onOrder, '0')
  assert.ok(!JSON.stringify(first).includes('17200'))
  assert.equal((await read('/admin/stock/replenishment?page=99')).page, 2)
  assert.equal((await read('/admin/stock/replenishment?q=missing')).total, 0)
  const state = await r.call('stock_backend.applySearchFilter', {
    listKey: 'stock.replenishment',
    returnTo: '/admin/stock/replenishment',
    query: 'Goods',
    customFilters: [
      { id: 'trigger', field: 'trigger', operator: 'equals', value: 'auto' },
      { id: 'minimum', field: 'minQuantity', operator: 'gt', value: '200' },
    ],
  })
  const filtered = await read(String(state.href))
  assert.equal(filtered.total, 1)
  assert.equal(filtered.rows[0].id, 'second-point')
  assert.equal(filtered.search.customFilters.length, 2)
  const groupedState = await r.call('stock_backend.applySearchFilter', {
    listKey: 'stock.replenishment',
    returnTo: '/admin/stock/replenishment',
    groupBy: ['warehouse'],
  })
  const grouped = await read(String(groupedState.href))
  assert.equal(grouped.groups[0].count, 2)
  assert.equal((await read(grouped.groups[0].href)).groups[0].rows.length, 2)
  const crossSite = await r.app.client.request('/admin/stock/replenishment/data', {
    method: 'POST',
    headers: { 'sec-fetch-site': 'cross-site' },
    body: '{}',
  })
  assert.equal(crossSite.status, 403)
})

test('P50 rechecks archived destinations and concurrent rules group only by matching supplier and location', async (t) => {
  const r = await seed(t)
  await r.savePoint()
  await r.app.fixture.withTenant('', async ({ adapter }) => {
    await adapter.run(
      `UPDATE ${adapter.quoteIdent(tableNameFor('stock.Location'))} SET active = ${process.env.KET_COMMERCE_PG ? '$1' : '?'} WHERE id = ${process.env.KET_COMMERCE_PG ? '$2' : '?'}`,
      [process.env.KET_COMMERCE_PG ? false : 0, 'wh:stock'],
    )
  })
  assert.equal((await r.run('archived-location')).ok, false)
  assert.equal((await r.orders()).length, 0)
  await r.app.fixture.withTenant('', async ({ adapter }) => {
    await adapter.run(
      `UPDATE ${adapter.quoteIdent(tableNameFor('stock.Location'))} SET active = ${process.env.KET_COMMERCE_PG ? '$1' : '?'} WHERE id = ${process.env.KET_COMMERCE_PG ? '$2' : '?'}`,
      [process.env.KET_COMMERCE_PG ? true : 1, 'wh:stock'],
    )
  })
  await r.save('product.saveRecord', {
    id: 'goods-two',
    name: 'Second product',
    type: 'goods',
    defaultCode: 'GOODS2',
    uomId: 'each',
    purchaseOk: true,
    isStorable: true,
  })
  await r.save('purchase.saveSupplierInfo', {
    id: 'supplier-two',
    partnerId: 'lotus',
    productTemplateId: 'goods-two',
    productUomId: 'each',
    minQty: '0',
    price: '99999',
    delay: 5,
    sequence: 1,
  })
  await r.savePoint({ id: 'second-point', productId: 'goods-two:default' })
  const [a, b] = await Promise.all([r.run('one'), r.run('two', 'second-point')])
  assert.equal(a.ok, true)
  assert.equal(b.ok, true)
  assert.equal(a.orderId, b.orderId)
  const rfq = await r.order(a.orderId)
  assert.equal(rfq.partnerId, 'lotus')
  // One request, its lines priced from the vendor price list.
  assert.deepEqual((rfq.lines as Row[]).map((line) => line.priceUnit).sort(), ['18000', '99999'])
  // What the run answers the warehouse carries no price.
  assert.ok(!JSON.stringify([a, b]).includes('99999'))
})

test('P50 warehouse operator can read supplier choices without purchase costs and viewers cannot run', async (t) => {
  const r = await seed(t)
  await r.savePoint()
  await r.app.fixture.call('user.syncRoleTemplates', {}, { actor: 'system:role-templates' })
  for (const [id, role] of [
    ['operator', 'warehouse-operator'],
    ['viewer', 'tenant-auditor'],
  ]) {
    await r.fixture('user.createUser', {
      id,
      login: id,
      name: id,
      password: 'test-password',
      defaultCompanyId: 'acme',
    })
    await r.fixture('user.grantCompany', { id: `${id}-company`, userId: id, companyId: 'acme' })
    await r.fixture('user.assignRole', { id: `${id}-role`, userId: id, roleId: `commerce.${role}` })
    await r.app.client.login({ login: id, password: 'test-password' })
    const choices = (await r.call('stock.listOrderpointSuppliers', {
      productId: 'goods:default',
      search: 'lot',
    })) as unknown as Row[]
    assert.equal(choices.length, 1)
    assert.equal(choices[0]!.name, 'lotus')
    assert.equal(choices[0]!.price, undefined)
    const response = await r.app.client.request('/admin/stock/record/replenishment/point/context?lang=en')
    assert.equal(response.status, 200)
    const context = await response.json()
    assert.equal(context.data.run, id === 'operator')
    assert.equal(context.data.supply.enabled, true)
    if (id === 'viewer')
      await assert.rejects(
        () => r.run('viewer-run'),
        (error: { status?: number }) => error.status === 403,
      )
  }
})

test('#1737 confirming the request drafts the receipt to the rule location, and a partial one keeps the supplier', async (t) => {
  const r = await seed(t)
  await r.save('stock.saveLocation', {
    id: 'wh:shelf',
    name: 'Shelf',
    usage: 'internal',
    parentId: 'wh:stock',
    warehouseId: 'wh',
  })
  await r.savePoint({ locationId: 'wh:shelf' })
  const run = await r.run('partial')
  const confirmed = await r.save('purchase.confirmOrder', { id: run.orderId })
  assert.equal(confirmed.ok, true)
  const pickingId = `${String(run.orderId)}:receipt`
  const receipt = await r.call('stock.getPicking', { id: pickingId })
  assert.deepEqual([receipt.partnerId, receipt.locationDestId], ['lotus', 'wh:shelf'])
  assert.equal((receipt.moves as Row[])[0]!.locationDestId, 'wh:shelf')
  // Confirmed, the request became the draft receipt: still on order, and counted once.
  let plan = await r.plan()
  assert.deepEqual([plan.onOrder, plan.incoming, plan.quantity], [200, 0, 0])
  await r.save('stock.confirmPicking', { id: pickingId })
  plan = await r.plan()
  assert.deepEqual([plan.onOrder, plan.incoming, plan.quantity], [0, 200, 0])
  await r.save('stock.saveMoveLine', { id: 'partial-line', moveId: 'partial:receipt', quantity: '40' })
  const completion = await r.save('stock.completePicking', { id: pickingId, createBackorder: true })
  assert.ok(completion.backorderId)
  const backorder = await r.call('stock.getPicking', { id: completion.backorderId })
  assert.equal(backorder.partnerId, 'lotus')
  assert.equal(backorder.partnerName, 'lotus')
  assert.equal(backorder.state, 'confirmed')
  assert.equal((backorder.moves as Row[])[0]!.productUomQty, '160')
  assert.equal((await r.plan()).quantity, 0)
})

test('P50 nullable schema upgrade preserves legacy rules, receipts and moves and replays cleanly', async (t) => {
  const r = await seed(t)
  await r.savePoint()
  await r.run('migration-move')
  const adapter = r.app.adapter!,
    manifest = compose(r.deployment.modules, { headless: true, companies: true })
  const schema = schemaFromManifest(manifest)
  const added: Record<string, string[]> = {
    'stock.Orderpoint': ['source', 'vendorId', 'leadDays'],
    'stock.Picking': ['partnerId', 'replenishmentGroup'],
    'stock.Move': ['replenishmentQuantity', 'replenishmentUomId'],
  }
  const legacy = structuredClone(schema)
  for (const [tableName, table] of Object.entries(legacy.tables)) {
    for (const column of added[table.model] ?? []) {
      delete table.columns[column]
      await adapter.exec(
        `ALTER TABLE ${adapter.quoteIdent(tableName)} DROP COLUMN ${adapter.quoteIdent(column)}`,
      )
    }
  }
  const tables = ['stock_orderpoint', 'stock_picking', 'stock_move']
  const before = await Promise.all(
    tables.map((table) =>
      adapter.all(`SELECT * FROM ${table} ORDER BY id`).then((rows) => rows.map((row) => ({ ...row }))),
    ),
  )
  await adapter.run(
    `UPDATE ket_migration SET schema = ${adapter.name === 'postgres' ? '$1' : '?'} WHERE id = 1`,
    [JSON.stringify(legacy)],
  )
  await migrateOne(adapter, manifest)
  const after = await adapter.all('SELECT * FROM stock_orderpoint')
  for (const [index, table] of tables.entries()) {
    const addedColumns = added[['stock.Orderpoint', 'stock.Picking', 'stock.Move'][index]!]!
    const restored = await adapter.all(`SELECT * FROM ${table} ORDER BY id`)
    assert.deepEqual(
      restored.map((row) =>
        Object.fromEntries(Object.entries(row).filter(([key]) => !addedColumns.includes(key))),
      ),
      before[index],
    )
  }
  assert.equal(after[0]!.source, null)
  assert.equal((await r.plan()).leadDays, 0)
  assert.deepEqual(await migrateOne(adapter, manifest), [])
})

test('P50 supplier picker can return to automatic selection and rejects nonstorable products', async (t) => {
  const r = await seed(t)
  const automatic = (await r.call('stock.listOrderpointSuppliers', {
    productId: 'goods:default',
    includeAutomatic: true,
    locale: 'en',
  })) as unknown as Row[]
  assert.deepEqual(automatic[0], { id: '', name: 'Follow product', delay: null })
  assert.deepEqual(
    (
      (await r.call('stock.listOrderpointSuppliers', {
        productId: 'goods:default',
        includeAutomatic: true,
        search: 'LOTUS',
      })) as unknown as Row[]
    ).map((row) => row.id),
    ['lotus'],
  )
  await r.save('product.saveRecord', {
    id: 'unstored',
    name: 'Unstored',
    defaultCode: 'UNSTORED',
    type: 'goods',
    uomId: 'each',
    purchaseOk: true,
    isStorable: false,
  })
  assert.equal(
    (await r.call('stock.saveOrderpoint', { ...r.point, productId: 'unstored:default' })).ok,
    false,
  )
})

test('P50 legacy create POST returns raw values and field errors instead of discarding an invalid form', async (t) => {
  const r = await seed(t)
  const form = new URLSearchParams(
    Object.fromEntries(
      Object.entries({ ...r.point, leadDays: '3.5', minQuantity: ' 00100 ' }).map(([key, value]) => [
        key,
        String(value ?? ''),
      ]),
    ),
  )
  const response = await r.app.client.request('/admin/stock/replenishment/new?lang=en', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  })
  assert.equal(response.status, 422)
  const html = await response.text()
  assert.match(html, /3\.5/)
  assert.match(html, / 00100 /)
  assert.match(html, /fieldErrors/)
  assert.match(html, /leadDays/)
  assert.deepEqual(await r.call('stock.listOrderpoints', {}), [])
  const valid = await r.app.client.request('/admin/stock/replenishment/new?lang=en', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...Object.fromEntries(form), leadDays: '' }).toString(),
  })
  assert.equal(valid.status, 200)
  assert.equal(new URL(valid.url).pathname, '/admin/stock/replenishment')
  assert.equal(((await r.call('stock.listOrderpoints', {})) as unknown as Row[]).length, 1)
})

test('#1866 forecast counts supplier requests once, then hands the quantity to their receipt', async (t) => {
  const r = await seed(t)
  await r.savePoint()
  const run = await r.run('forecast-run')
  const detail = async () =>
    (await r.call('stock.getForecastDetail', { warehouseId: 'wh', productId: 'goods:default' })).line as Row
  let line = await detail()
  assert.deepEqual([line.onOrder, line.incoming, line.forecast], [200, 0, 0])
  assert.equal(line.onOrder, (await r.plan()).onOrder)
  const rfq = await r.order(run.orderId)
  assert.deepEqual(
    (line.drafts as Row[]).map((draft) => [draft.kind, draft.pickingName, draft.quantity, draft.href]),
    [['purchase', rfq.name, 200, `/admin/purchase/rfqs/${encodeURIComponent(String(run.orderId))}`]],
  )
  const collection = (await r.call('stock.getForecastCollection', { warehouseId: 'wh' })).rows as Row[]
  assert.equal(collection.find((row) => row.productId === 'goods:default')!.onOrder, 200)
  await r.save('purchase.confirmOrder', { id: run.orderId })
  line = await detail()
  assert.equal((line.drafts as Row[]).filter((draft) => draft.kind === 'purchase').length, 0)
  assert.equal(Number(line.onOrder) + Number(line.incoming), 200)
  const [receipt] = (await r.call('stock.listPickings', {})) as unknown as Row[]
  await r.save('stock.confirmPicking', { id: receipt!.id })
  line = await detail()
  assert.deepEqual([line.onOrder, line.incoming, line.forecast], [0, 200, 200])
})

test('#1866 RFQ forecast respects product units, receipt destinations, open states and company scope', async (t) => {
  const r = await seed(t)
  await r.save('stock.saveWarehouse', { id: 'east-wh', name: 'East warehouse', code: 'EAST' })
  await r.save('uom.saveUnit', { id: 'box', name: 'Box of 12', relativeUomId: 'each', relativeFactor: '12' })
  await r.save('product.addTemplateUom', { templateId: 'goods', uomId: 'box' })
  for (const [id, state, quantity] of [
    ['draft-rfq', 'draft', '2'],
    ['sent-rfq', 'sent', '3'],
    ['approval-rfq', 'to approve', '4'],
    ['cancelled-rfq', 'cancel', '50'],
    ['confirmed-rfq', 'purchase', '60'],
    ['done-rfq', 'done', '70'],
    ['foreign-rfq', 'draft', '80'],
  ]) {
    await r.save('purchase.createOrder', {
      id,
      partnerId: 'east',
      pickingTypeId: 'wh:incoming',
    })
    await r.save('purchase.addLine', {
      id: `${id}-line`,
      orderId: id,
      productId: 'goods:default',
      productQty: quantity,
      productUomId: 'box',
      priceUnit: '1',
    })
    const placeholders = process.env.KET_COMMERCE_PG ? ['$1', '$2'] : ['?', '?']
    await r.app.adapter!.run(
      `UPDATE purchase_order SET state = ${placeholders[0]} WHERE id = ${placeholders[1]}`,
      [state!, id!],
    )
  }
  await r.app.adapter!.run(
    "UPDATE purchase_order SET \"locationDestId\" = 'east-wh:stock' WHERE id = 'sent-rfq'",
  )
  // Even a legacy row retaining this catalogue reference must never cross the active company.
  await r.app.adapter!.run("UPDATE purchase_order SET \"companyId\" = 'other' WHERE id = 'foreign-rfq'")
  await r.app.adapter!.run(
    "UPDATE purchase_order_line SET \"companyId\" = 'other' WHERE id = 'foreign-rfq-line'",
  )
  await r.savePoint()
  const adapter = r.app.adapter!
  const read = adapter.all.bind(adapter)
  const purchaseReads: Array<{ sql: string; ids: string[] }> = []
  t.mock.method(adapter, 'all', async (...args: Parameters<typeof adapter.all>) => {
    const rows = await read(...args)
    if (/\bpurchase_order(?:_line)?\b/.test(args[0]))
      purchaseReads.push({ sql: args[0], ids: rows.map((row) => String(row.id)) })
    return rows
  })
  const assertBoundedPurchaseReads = () => {
    // Verify the actual DB result boundary, not only totals after JavaScript filtering.
    assert.ok(purchaseReads.some((read) => /\bpurchase_order_line\b/.test(read.sql)))
    assert.ok(
      purchaseReads.every((read) =>
        read.ids.every((id) => !/^(cancelled|confirmed|done|foreign)-rfq/.test(id)),
      ),
      'forecast and each rule must not load closed orders or their historical lines',
    )
    purchaseReads.length = 0
  }
  const rows = (await r.call('stock.getForecastCollection', {})).rows as Row[]
  assertBoundedPurchaseReads()
  assert.equal((await r.plan()).onOrder, 72)
  assertBoundedPurchaseReads()
  assert.equal(rows.find((row) => row.warehouseId === 'wh')!.onOrder, 72)
  assert.equal(rows.find((row) => row.warehouseId === 'east-wh')!.onOrder, 36)
  assert.ok(rows.every((row) => row.forecast === 0 && row.incoming === 0))
  const detail = (await r.call('stock.getForecastDetail', { warehouseId: 'wh', productId: 'goods:default' }))
    .line as Row
  assert.deepEqual((detail.drafts as Row[]).map((row) => row.moveId).sort(), [
    'purchase:approval-rfq-line',
    'purchase:draft-rfq-line',
  ])
})

test('#1866 forecast links RFQs only for purchase readers and explains on-order supply in VI and EN', async (t) => {
  const r = await seed(t)
  await r.savePoint()
  const run = await r.run('forecast-link')
  const rfq = await r.order(run.orderId)
  const path = '/admin/stock/forecast/wh/goods%3Adefault'
  const href = `/admin/purchase/rfqs/${encodeURIComponent(String(run.orderId))}`
  const ownerHtml = await (await r.app.client.request(`${path}?lang=en`)).text()
  assert.ok(ownerHtml.includes(href))
  assert.ok(ownerHtml.includes('unconfirmed requests for quotation'))
  await r.fixture('user.saveRole', { id: 'forecast-reader', name: 'Forecast reader' })
  for (const fnKey of ['stock.getForecastCollection', 'stock.getForecastDetail'])
    await r.fixture('user.grantFunction', {
      id: `forecast-reader:${fnKey}`,
      roleId: 'forecast-reader',
      fnKey,
    })
  await r.fixture('user.createUser', {
    id: 'forecast-reader',
    login: 'forecast-reader',
    password: 'test-password',
    name: 'Forecast reader',
    defaultCompanyId: 'acme',
  })
  await r.fixture('user.grantCompany', {
    id: 'forecast-reader-company',
    userId: 'forecast-reader',
    companyId: 'acme',
  })
  await r.fixture('user.assignRole', {
    id: 'forecast-reader-role',
    userId: 'forecast-reader',
    roleId: 'forecast-reader',
  })
  const client = r.app.client.anonymous()
  await client.login({ login: 'forecast-reader', password: 'test-password' })
  const response = await client.request(`${path}?lang=vi`)
  assert.equal(response.status, 200)
  const html = await response.text()
  assert.ok(html.includes(String(rfq.name)))
  assert.ok(html.includes('yêu cầu báo giá chưa xác nhận'))
  assert.ok(!html.includes(href), 'a stock-only reader gets the RFQ number without a forbidden link')
})
