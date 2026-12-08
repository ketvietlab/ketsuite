import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Row } from '@ketvietlab/ketjs'
import { boot } from './fixtures/sale/commerce.ts'

/**
 * M11, a sale sees the orders it opened: the sale's page lists each with its number and state, flags
 * one that used a component below zero (Thiếu tồn) and one nobody has recorded use on yet (Chưa báo số),
 * and links it to its page, whose Back returns to the sale. A reader who may not read production
 * orders gets none of them from the server.
 */

const password = 'correct horse'
const PACKER = 'Lê Đóng Gói'
// The apple as the order's log names it.
const APPLE = 'Táo'
const ROLES: Record<string, string[]> = {
  // Reads the sale only.
  seller: ['sale.getOrder'],
  // Reads the sale and lists its orders, but may not open one.
  lister: ['sale.getOrder', 'manufacturing.listSaleProductions'],
  // Reads the sale, its orders and their pages.
  reader: [
    'sale.getOrder',
    'manufacturing.listSaleProductions',
    'manufacturing.getProduction',
    'manufacturing.productionQueue',
  ],
}

const basketShop = async (t: Parameters<typeof boot>[0]) => {
  const r = await boot(t)
  await r.save('stock.saveWarehouse', { id: 'hcm', name: 'HCM', code: 'HCM' })
  await r.save('stock.saveLocation', { id: 'production', name: 'Sản xuất', usage: 'production' })
  await r.save('stock.saveLocation', { id: 'count', name: 'Kiểm kê', usage: 'inventory' })
  await r.save('partner.savePartner', { id: 'buyer', kind: 'company', name: 'Buyer' })
  await r.save('partner.grantRole', { id: 'buyer-role', partnerId: 'buyer', role: 'customer' })
  for (const [id, name, stock] of [
    ['apple', 'Táo', '5'],
    ['basket', 'Giỏ quà GQ-01', null],
    ['card', 'Thiệp', null],
  ] as const) {
    await r.save('product.saveRecord', {
      id,
      name,
      type: 'goods',
      defaultCode: id.toUpperCase(),
      uomId: 'each',
      listPrice: '100',
      saleOk: true,
    })
    await r.save('stock.configureProduct', { templateId: id, isStorable: true, tracking: 'none' })
    await r.save('product.setCost', { productId: `${id}:default`, standardPrice: '10' })
    if (stock)
      await r.save('stock.adjustInventory', {
        id: `seed-${id}`,
        productId: `${id}:default`,
        locationId: 'hcm:stock',
        inventoryLocationId: 'count',
        countedQuantity: stock,
        productUomId: 'each',
      })
  }
  await r.save('manufacturing.saveBom', {
    id: 'gq01',
    code: 'GQ-01',
    productId: 'basket:default',
    productQty: '1',
    productUomId: 'each',
    lines: [{ id: 'gq01-apple', productId: 'apple:default', productQty: '2', productUomId: 'each' }],
  })
  await r.save('manufacturing.saveMakeToOrder', { added: ['basket:default'] })
  // Two baskets on one sale open two orders; a sale of cards opens none.
  await r.save('sale.createOrder', { id: 'so-gift', partnerId: 'buyer', warehouseId: 'hcm' })
  for (const line of ['l-1', 'l-2'])
    await r.save('sale.addLine', {
      id: line,
      orderId: 'so-gift',
      productId: 'basket:default',
      productUomId: 'each',
      productUomQty: '1',
    })
  await r.save('sale.confirmOrder', { id: 'so-gift' })
  await r.save('sale.createOrder', { id: 'so-card', partnerId: 'buyer', warehouseId: 'hcm' })
  await r.save('sale.addLine', {
    id: 'l-card',
    orderId: 'so-card',
    productId: 'card:default',
    productUomId: 'each',
    productUomQty: '1',
  })
  await r.save('sale.confirmOrder', { id: 'so-card' })
  // The first is confirmed and reserves its apples; the second stays a draft.
  await r.save('manufacturing.confirmProduction', {
    id: 'sale:l-1',
    version: (await r.call('manufacturing.getProduction', { id: 'sale:l-1' })).version,
  })
  for (const [role, functions] of Object.entries(ROLES)) {
    await r.fixture('user.saveRole', { id: `${role}-role`, name: role })
    for (const fnKey of functions)
      await r.fixture('user.grantFunction', { id: `${role}-role:${fnKey}`, roleId: `${role}-role`, fnKey })
    await r.fixture('user.createUser', {
      id: role,
      login: role,
      password,
      name: role,
      defaultCompanyId: 'acme',
    })
    await r.fixture('user.grantCompany', { id: `${role}:acme`, userId: role, companyId: 'acme' })
    await r.fixture('user.assignRole', { id: `${role}:role`, userId: role, roleId: `${role}-role` })
  }
  const as = async (login: string) => {
    await r.app.client.logout()
    await r.app.client.login({ login, password })
  }
  const context = async (id: string) => {
    const response = await r.app.client.get(`/admin/sales/record/${id}/context?lang=vi`)
    assert.equal(response.status, 200)
    const body = await response.text()
    return { body, data: (JSON.parse(body) as { data: Row }).data }
  }
  return { ...r, as, context }
}

const flags = (productions: unknown) =>
  (productions as Row[]).map((row) => [row.name, row.stateLabel, row.short, row.reported])

test('sale order productions HTTP: the sale lists its orders with their state and flags, and an order without any lists none', async (t) => {
  const r = await basketShop(t)
  const names = await Promise.all(
    ['sale:l-1', 'sale:l-2'].map(async (id) =>
      String((await r.call('manufacturing.getProduction', { id })).name),
    ),
  )
  const opened = await r.context('so-gift')
  assert.deepEqual(flags(opened.data.productions), [
    [names[0], 'Đã xác nhận', false, false],
    [names[1], 'Nháp', false, false],
  ])
  const [first] = opened.data.productions as Row[]
  assert.equal(first!.productName, 'Giỏ quà GQ-01')
  assert.equal(first!.quantity, '1 Each')
  assert.equal(first!.href, '/admin/manufacturing/orders/sale%3Al-1?lang=vi')

  // A card added to the first basket and dropped again is logged, but no use was reported (F4).
  for (const change of [
    { components: [{ productId: 'card:default' }] },
    { components: [], removed: ['card:default'] },
  ])
    assert.equal((await r.call('manufacturing.consumeProduction', { id: 'sale:l-1', ...change })).ok, true)
  assert.equal(
    ((await r.call('manufacturing.listConsumptionReports', { productionId: 'sale:l-1' })) as unknown as Row[])
      .length,
    2,
  )
  assert.deepEqual(flags((await r.context('so-gift')).data.productions), [
    [names[0], 'Đã xác nhận', false, false],
    [names[1], 'Nháp', false, false],
  ])

  // The first is recorded past the stock (6 apples of 5): it goes below zero and is reported.
  const used = await r.call('manufacturing.consumeProduction', {
    id: 'sale:l-1',
    components: [{ productId: 'apple:default', consumed: '6' }],
  })
  assert.equal(used.ok, true, JSON.stringify(used))
  assert.deepEqual(flags((await r.context('so-gift')).data.productions), [
    [names[0], 'Đang sản xuất', true, true],
    [names[1], 'Nháp', false, false],
  ])

  // A sale that opened no order has nothing for the card to show.
  assert.deepEqual((await r.context('so-card')).data.productions, [])
})

test('sale order productions HTTP: a reader who may not read production orders gets none, and one who may not open them gets no link', async (t) => {
  const r = await basketShop(t)
  const name = String((await r.call('manufacturing.getProduction', { id: 'sale:l-1' })).name)

  await r.as('seller')
  const sold = await r.context('so-gift')
  assert.deepEqual(sold.data.productions, [])
  assert.equal(sold.body.includes(name), false, 'no order number reaches the reader')
  assert.equal(sold.body.includes('/admin/manufacturing/orders/'), false)
  await assert.rejects(
    () => r.app.client.call('manufacturing.listSaleProductions', { saleOrderId: 'so-gift' }),
    (error: unknown) => (error as { status?: number }).status === 403,
  )

  await r.as('lister')
  const listed = (await r.context('so-gift')).data.productions as Row[]
  assert.deepEqual(
    listed.map((row) => [row.name, row.href]),
    [
      [name, null],
      [String(listed[1]!.name), null],
    ],
  )

  await r.as('reader')
  assert.deepEqual(
    ((await r.context('so-gift')).data.productions as Row[]).map((row) => row.href),
    ['/admin/manufacturing/orders/sale%3Al-1?lang=vi', '/admin/manufacturing/orders/sale%3Al-2?lang=vi'],
  )
})

test('sale order productions HTTP: the order page opened from the sale has a Back to it, kept across its own forms, and follows no other site', async (t) => {
  const r = await basketShop(t)
  const sale = '/admin/sales/orders/so-gift?lang=vi'
  const page = (returnTo: string) =>
    `/admin/manufacturing/orders/sale%3Al-1?lang=vi&returnTo=${encodeURIComponent(returnTo)}`
  const backOf = (body: string) =>
    [...body.matchAll(/<a[^>]*href="([^"]*)"[^>]*>(?:(?!<\/a>)[\s\S])*Quay lại/g)].map((match) =>
      match[1]!.replaceAll('&amp;', '&'),
    )

  const opened = await (await r.app.client.get(page(sale))).text()
  assert.deepEqual(backOf(opened), [sale])
  // Its forms post back to the page with the way back on it.
  assert.match(
    opened,
    /action="\/admin\/manufacturing\/orders\/sale%3Al-1\?lang=vi&amp;returnTo=%2Fadmin%2Fsales%2Forders%2Fso-gift%3Flang%3Dvi"/,
  )
  const posted = await r.app.client.post(page(sale), new URLSearchParams({ action: 'start' }), {
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    redirect: 'manual',
  })
  assert.equal(posted.status, 303)
  const location = posted.headers.get('location')!
  assert.equal(new URL(location, 'http://ket.local').searchParams.get('returnTo'), sale)
  // A way back that fails the check is not carried to the next page either.
  const astray = await r.app.client.post(
    page('//example.com/admin/sales'),
    new URLSearchParams({ action: 'start' }),
    { headers: { 'content-type': 'application/x-www-form-urlencoded' }, redirect: 'manual' },
  )
  assert.equal(
    new URL(astray.headers.get('location')!, 'http://ket.local').searchParams.has('returnTo'),
    false,
  )

  // Opened from anywhere else, or by itself, it has no Back.
  for (const elsewhere of [
    'https://example.com/admin/sales',
    '//example.com/admin/sales',
    '/account',
    'javascript:alert(1)',
    '/admin/../account',
    '/admin/%2e%2e/account',
    '/admin\\..\\account',
    '/admin/\\evil.example',
  ])
    assert.deepEqual(backOf(await (await r.app.client.get(page(elsewhere))).text()), [], elsewhere)
  assert.deepEqual(
    backOf(await (await r.app.client.get('/admin/manufacturing/orders/sale%3Al-1?lang=vi')).text()),
    [],
  )
})

test('sale order productions HTTP: each order shows its latest report, from the ERP or the staff app, and a reader who may not read the sale reads none (D-7)', async (t) => {
  const r = await basketShop(t)
  const latest = async () =>
    ((await r.context('so-gift')).data.productions as Row[]).map((row) => row.latest as Row | null)

  // Nobody has reported yet: neither order shows a report.
  assert.deepEqual(await latest(), [null, null])

  // The ERP records for the floor: the owner records as the floor and reported it.
  const recorded = await r.call('manufacturing.consumeProduction', {
    id: 'sale:l-1',
    components: [{ productId: 'apple:default', consumed: '2' }],
  })
  assert.equal(recorded.ok, true, JSON.stringify(recorded))
  const [fromErp, draft] = await latest()
  assert.equal(fromErp!.by, 'Owner')
  assert.match(String(fromErp!.at), /\d/)
  assert.deepEqual(fromErp!.lines, [`${APPLE}: 2 Each`])
  assert.equal(draft, null, 'an order nobody reported on shows none')

  // A packer reports in the staff app for themselves: the sale shows them, as the ERP figures.
  await r.fixture('user.saveRole', { id: 'packer-role', name: 'packer' })
  for (const fnKey of [
    'manufacturing.productionQueue',
    'manufacturing.getProduction',
    'manufacturing.getConsumption',
    'manufacturing.consumeProduction',
    'manufacturing.recordsForFloor',
  ])
    await r.fixture('user.grantFunction', { id: `packer-role:${fnKey}`, roleId: 'packer-role', fnKey })
  await r.fixture('user.createUser', {
    id: 'packer',
    login: 'packer',
    password,
    name: PACKER,
    defaultCompanyId: 'acme',
  })
  await r.fixture('user.grantCompany', { id: 'packer:acme', userId: 'packer', companyId: 'acme' })
  await r.fixture('user.assignRole', { id: 'packer:role', userId: 'packer', roleId: 'packer-role' })
  await r.as('packer')
  const csrf = String(
    ((await r.app.client.json('/api/staff/v1/bootstrap')) as { data: { csrfToken: string } }).data.csrfToken,
  )
  const order = (await r.app.client.json('/api/staff/v1/shop-floor/orders/sale%3Al-1')) as { data: Row }
  // Recorded a moment later than the ERP report, as a person would.
  await new Promise((resolve) => setTimeout(resolve, 5))
  const staff = await r.app.client.request('/api/staff/v1/shop-floor/orders/sale%3Al-1/consume', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-csrf-token': csrf,
      'idempotency-key': 'packer-use-0001',
    },
    body: JSON.stringify({
      expectedVersion: Number(order.data.version),
      components: [{ productId: 'apple:default', consumed: '3' }],
    }),
  })
  assert.equal(staff.status, 200, await staff.clone().text())
  await r.app.client.logout()
  await r.app.client.login({ login: 'owner', password: 'test-password' })

  // Reported twice: the sale shows the latest, the order's log keeps both.
  const [fromStaff] = await latest()
  assert.equal(fromStaff!.by, PACKER)
  assert.deepEqual(fromStaff!.lines, [`${APPLE}: 3 Each`])
  const log = (await r.call('manufacturing.listConsumptionReports', {
    productionId: 'sale:l-1',
  })) as unknown as Row[]
  assert.deepEqual(
    log.map((report) => [(report.reportedBy as Row).name, report.forSale]),
    [
      [PACKER, false],
      ['Owner', false],
    ],
  )
  // The way to the full log opens the order at its reports.
  const page = await (await r.app.client.get('/admin/manufacturing/orders/sale%3Al-1?lang=vi')).text()
  assert.match(page, /id="manufacturing-order-reports"/)
  assert.ok(page.includes(PACKER))

  // A reader who may read the sale but not its orders reads nobody's report; one who may not read
  // the sale reads nothing of it.
  await r.as('seller')
  const sold = await r.context('so-gift')
  assert.deepEqual(sold.data.productions, [])
  assert.equal(sold.body.includes(PACKER), false)
  await r.fixture('user.saveRole', { id: 'floor-role', name: 'floor' })
  await r.fixture('user.grantFunction', {
    id: 'floor-role:list',
    roleId: 'floor-role',
    fnKey: 'manufacturing.listSaleProductions',
  })
  await r.fixture('user.createUser', {
    id: 'floor',
    login: 'floor',
    password,
    name: 'floor',
    defaultCompanyId: 'acme',
  })
  await r.fixture('user.grantCompany', { id: 'floor:acme', userId: 'floor', companyId: 'acme' })
  await r.fixture('user.assignRole', { id: 'floor:role', userId: 'floor', roleId: 'floor-role' })
  await r.as('floor')
  const refused = await r.app.client.get('/admin/sales/record/so-gift/context?lang=vi')
  assert.notEqual(refused.status, 200)
  assert.equal((await refused.text()).includes(PACKER), false)
})
