import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Row } from '@ketvietlab/ketjs'
import { boot } from './fixtures/sale/commerce.ts'
// After the fixture, which loads the modules in the order they import each other.
import {
  COUNTED_PIECES,
  countedPiecesOf,
} from '../packages/ketsuite/src/modules/manufacturing/functions/recording.ts'

/**
 * M11, sales records for the floor (owner 10-11-2026): the floor records use on every order; a
 * salesperson on the orders of their own sales, a sales lead on every order a sale opened, and either
 * names who on the floor reported the figures. Each record is logged and shown on the order page.
 */

const password = 'correct horse'
const READS = [
  'manufacturing.getProduction',
  'manufacturing.getConsumption',
  'manufacturing.getBom',
  'manufacturing.productionQueue',
  'manufacturing.recordingOptions',
  'manufacturing.listConsumptionReports',
  'product.listVariants',
  'uom.listUnits',
]
const ROLES: Record<string, string[]> = {
  floor: [
    ...READS,
    'manufacturing.consumeProduction',
    'manufacturing.recordsForFloor',
    'manufacturing.startWorkOrder',
    'manufacturing.getWorkOrder',
  ],
  worker: ['manufacturing.startWorkOrder'],
  sales: [...READS, 'manufacturing.consumeProduction'],
  lead: [...READS, 'manufacturing.consumeProduction', 'manufacturing.recordsForAnySale'],
}
const PEOPLE = [
  ['loc', 'Trần Văn Lộc', 'floor'],
  ['hung', 'Ngô Văn Hùng', 'worker'],
  ['lan', 'Lê Thị Lan', 'sales'],
  ['tam', 'Đỗ Văn Tâm', 'sales'],
  ['minh', 'Phạm Quang Minh', 'lead'],
] as const

const basketShop = async (t: Parameters<typeof boot>[0]) => {
  const r = await boot(t)
  await r.save('stock.saveWarehouse', { id: 'hcm', name: 'HCM', code: 'HCM' })
  await r.save('stock.saveLocation', { id: 'production', name: 'Sản xuất', usage: 'production' })
  await r.save('stock.saveLocation', { id: 'count', name: 'Kiểm kê', usage: 'inventory' })
  await r.save('partner.savePartner', { id: 'buyer', kind: 'company', name: 'Buyer' })
  await r.save('partner.grantRole', { id: 'buyer-role', partnerId: 'buyer', role: 'customer' })
  for (const [id, name, stock] of [
    ['apple', 'Táo', '50'],
    ['kiwi', 'Kiwi', '50'],
    ['basket', 'Giỏ quà GQ-01', null],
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
  await r.save('manufacturing.saveWorkCenter', { id: 'pack', code: 'PACK', name: 'Đóng giỏ', capacity: '1' })
  await r.save('manufacturing.saveBom', {
    id: 'gq01',
    code: 'GQ-01',
    productId: 'basket:default',
    productQty: '1',
    productUomId: 'each',
    lines: [
      { id: 'gq01-apple', productId: 'apple:default', productQty: '2', productUomId: 'each' },
      { id: 'gq01-kiwi', productId: 'kiwi:default', productQty: '1', productUomId: 'each' },
    ],
    operations: [
      { id: 'gq01-pack', name: 'Đóng giỏ', workCenterId: 'pack', durationExpected: 10, sequence: 1 },
    ],
  })
  await r.save('manufacturing.saveMakeToOrder', { added: ['basket:default'] })
  for (const [role, functions] of Object.entries(ROLES)) {
    await r.fixture('user.saveRole', { id: `${role}-role`, name: role })
    for (const fnKey of functions)
      await r.fixture('user.grantFunction', { id: `${role}-role:${fnKey}`, roleId: `${role}-role`, fnKey })
  }
  for (const [id, name, role] of PEOPLE) {
    await r.fixture('user.createUser', { id, login: id, password, name, defaultCompanyId: 'acme' })
    await r.fixture('user.grantCompany', { id: `${id}:acme`, userId: id, companyId: 'acme' })
    await r.fixture('user.assignRole', { id: `${id}:role`, userId: id, roleId: `${role}-role` })
  }
  // Lan sold one basket and Tâm another; the floor planned a third by hand, from no sale.
  for (const [sale, seller] of [
    ['so-lan', 'lan'],
    ['so-tam', 'tam'],
  ] as const) {
    await r.save('sale.createOrder', { id: sale, partnerId: 'buyer', warehouseId: 'hcm', userId: seller })
    await r.save('sale.addLine', {
      id: `l-${seller}`,
      orderId: sale,
      productId: 'basket:default',
      productUomId: 'each',
      productUomQty: '1',
    })
    await r.save('sale.confirmOrder', { id: sale })
  }
  await r.save('manufacturing.saveProduction', {
    id: '0001',
    name: 'HCM/SX/0101',
    bomId: 'gq01',
    productQty: '1',
    productUomId: 'each',
    sourceLocationId: 'hcm:stock',
    productionLocationId: 'production',
    destinationLocationId: 'hcm:stock',
    scheduledStart: '2026-11-11T01:00:00.000Z',
  })
  for (const id of ['sale:l-lan', 'sale:l-tam', '0001'])
    await r.save('manufacturing.confirmProduction', {
      id,
      version: (await r.call('manufacturing.getProduction', { id })).version,
    })
  const as = async (login: string) => {
    await r.app.client.logout()
    await r.app.client.login({ login, password })
  }
  const attempt = async (fn: string, input: Row) => (await r.app.client.call<Row>(fn, input)).value
  const consumed = async (id: string) =>
    Object.fromEntries(
      ((await r.fixture('manufacturing.getConsumption', { id })).components as Row[]).map((line) => [
        String(line.productId).replace(':default', ''),
        String(line.consumed),
      ]),
    )
  const codes = (result: Row) => ((result.errors as Row[] | undefined) ?? []).map((error) => error.code)
  return { ...r, as, attempt, consumed, codes }
}

const apple = (consumed: string) => [{ productId: 'apple:default', consumed }]

test('manufacturing sale record HTTP: sales records only on its own sales, names who reported, and each record is logged', async (t) => {
  const r = await basketShop(t)

  // Lan records on the order of her own sale, and must name someone on the floor.
  await r.as('lan')
  const options = await r.attempt('manufacturing.recordingOptions', { id: 'sale:l-lan' })
  assert.deepEqual(
    [options.record, options.forSale, (options.reporters as Row[]).map((person) => person.name)],
    // The floor is whoever runs operations; the owner holds everything, so counts too.
    [true, true, ['Ngô Văn Hùng', 'Owner', 'Trần Văn Lộc']],
  )
  assert.deepEqual(
    r.codes(await r.attempt('manufacturing.consumeProduction', { id: 'sale:l-lan', components: apple('1') })),
    ['manufacturing.error.reporterRequired'],
  )
  // Only someone on the floor reports: not the sales lead, not a stranger.
  for (const reportedBy of ['minh', 'nobody'])
    assert.deepEqual(
      r.codes(
        await r.attempt('manufacturing.consumeProduction', {
          id: 'sale:l-lan',
          components: apple('1'),
          reportedBy,
        }),
      ),
      ['manufacturing.error.reporterRequired'],
    )
  assert.deepEqual(await r.consumed('sale:l-lan'), { apple: '0', kiwi: '0' }, 'a refusal records nothing')
  const recorded = await r.attempt('manufacturing.consumeProduction', {
    id: 'sale:l-lan',
    components: apple('1'),
    reportedBy: 'hung',
  })
  assert.equal(recorded.ok, true, JSON.stringify(recorded))
  assert.deepEqual(await r.consumed('sale:l-lan'), { apple: '1', kiwi: '0' })

  // Not hers: another's sale, and an order from no sale, are refused on the server with their own codes.
  assert.deepEqual(
    r.codes(
      await r.attempt('manufacturing.consumeProduction', {
        id: 'sale:l-tam',
        components: apple('1'),
        reportedBy: 'hung',
      }),
    ),
    ['manufacturing.error.recordNotYourSale'],
  )
  assert.deepEqual(
    r.codes(
      await r.attempt('manufacturing.consumeProduction', {
        id: '0001',
        components: apple('1'),
        reportedBy: 'hung',
      }),
    ),
    ['manufacturing.error.recordNoSale'],
  )
  assert.deepEqual(
    [
      (await r.attempt('manufacturing.recordingOptions', { id: 'sale:l-tam' })).code,
      (await r.attempt('manufacturing.recordingOptions', { id: '0001' })).code,
    ],
    ['manufacturing.error.recordNotYourSale', 'manufacturing.error.recordNoSale'],
  )
  assert.deepEqual(await r.consumed('sale:l-tam'), { apple: '0', kiwi: '0' })
  assert.deepEqual(await r.consumed('0001'), { apple: '0', kiwi: '0' })

  // The sales lead records on every order a sale opened, never on one from no sale.
  await r.as('minh')
  assert.equal(
    (
      await r.attempt('manufacturing.consumeProduction', {
        id: 'sale:l-tam',
        components: [{ productId: 'kiwi:default', consumed: '1' }],
        reportedBy: 'loc',
      })
    ).ok,
    true,
  )
  assert.deepEqual(
    r.codes(
      await r.attempt('manufacturing.consumeProduction', {
        id: '0001',
        components: apple('1'),
        reportedBy: 'loc',
      }),
    ),
    ['manufacturing.error.recordNoSale'],
  )

  // The floor records on every order and reported the figures itself unless it says otherwise.
  await r.as('loc')
  const floor = await r.attempt('manufacturing.recordingOptions', { id: '0001' })
  assert.deepEqual([floor.record, floor.forSale], [true, false])
  for (const id of ['0001', 'sale:l-tam'])
    assert.equal(
      (await r.attempt('manufacturing.consumeProduction', { id, components: apple('2') })).ok,
      true,
    )
  // A worker who only runs operations records nothing.
  await r.as('hung')
  await assert.rejects(
    () => r.app.client.call('manufacturing.consumeProduction', { id: '0001', components: apple('3') }),
    (error: unknown) => (error as { status?: number }).status === 403,
  )

  // Each record is logged: who recorded, who reported, the issue, and the lines with their totals.
  const reports = async (productionId: string) =>
    ((await r.fixture('manufacturing.listConsumptionReports', { productionId })) as unknown as Row[]).map(
      (report) => [
        (report.recordedBy as Row).id,
        (report.reportedBy as Row).id,
        report.forSale,
        String(report.pickingId).startsWith(`${productionId}:consume:`),
        (report.lines as Row[]).map((line) => [line.productId, line.quantity, line.consumed, line.pieces]),
      ],
    )
  assert.deepEqual(await reports('sale:l-lan'), [
    ['lan', 'hung', true, true, [['apple:default', '1', '1', null]]],
  ])
  assert.deepEqual(await reports('sale:l-tam'), [
    ['loc', 'loc', false, true, [['apple:default', '2', '2', null]]],
    ['minh', 'loc', true, true, [['kiwi:default', '1', '1', null]]],
  ])
  assert.deepEqual(await reports('0001'), [['loc', 'loc', false, true, [['apple:default', '2', '2', null]]]])
})

test('manufacturing sale record HTTP: the order page asks sales who reported, lists the records, and links no operation sales cannot open', async (t) => {
  const r = await basketShop(t)
  const page = async (id: string) => {
    const response = await r.app.client.get(`/admin/manufacturing/orders/${encodeURIComponent(id)}?lang=vi`)
    return { status: response.status, body: await response.text() }
  }
  const post = (id: string, fields: Record<string, string>) =>
    r.app.client.post(
      `/admin/manufacturing/orders/${encodeURIComponent(id)}?lang=vi`,
      new URLSearchParams({ action: 'consume', ...fields }),
      { headers: { 'content-type': 'application/x-www-form-urlencoded' }, redirect: 'manual' },
    )
  const grid = (consumed: number) =>
    JSON.stringify({
      added: [],
      updated: [{ id: 'apple:default', values: { consumed } }],
      removed: [],
      order: null,
    })

  await r.as('lan')
  const own = await page('sale:l-lan')
  assert.equal(own.status, 200)
  assert.match(own.body, /Người báo số/)
  assert.match(own.body, /Chọn người báo số/)
  assert.match(own.body, /Ngô Văn Hùng/)
  assert.doesNotMatch(own.body, /Tôi tự đếm/)
  // The operation is listed, but sales may not open its page, so it is no link.
  assert.match(own.body, /Đóng giỏ/)
  assert.doesNotMatch(own.body, /\/admin\/manufacturing\/work\//)
  // Nor is sales offered what it may not do to the order: close, cancel or run an operation.
  for (const label of [/Hoàn tất sản xuất/, /Huỷ lệnh/, />Bắt đầu</]) assert.doesNotMatch(own.body, label)
  // Without a reporter the page refuses in words; with one it records and lists the record.
  const refused = await post('sale:l-lan', { components: grid(1) })
  assert.equal(refused.status, 200)
  assert.match(await refused.text(), /Chọn người báo số ở xưởng/)
  assert.equal((await post('sale:l-lan', { components: grid(1), reportedBy: 'hung' })).status, 303)
  const logged = await page('sale:l-lan')
  assert.match(logged.body, /Các lần báo số/)
  assert.match(logged.body, /Lê Thị Lan/)
  assert.match(logged.body, /Táo: 1 Each/)
  // Another's sale opens to read, without the use form.
  const other = await page('sale:l-tam')
  assert.equal(other.status, 200)
  // No use form, by its id: the page's guide names the action too.
  assert.doesNotMatch(other.body, /id="manufacturing-order-consume"/)
  assert.doesNotMatch(other.body, /Người báo số/)

  // The floor counted itself by default, and opens the operation.
  await r.as('loc')
  const floor = await page('0001')
  assert.match(floor.body, /Tôi tự đếm/)
  assert.match(floor.body, /\/admin\/manufacturing\/work\//)
  assert.equal((await post('0001', { components: grid(2) })).status, 303)
  assert.match((await page('0001')).body, /Các lần báo số[\s\S]*Tôi tự đếm/)
  // Whoever holds them is offered them as before.
  await r.app.client.logout()
  await r.app.client.login({ login: 'owner', password: 'test-password' })
  const owner = (await page('sale:l-lan')).body
  for (const label of [/Hoàn tất sản xuất/, /Huỷ lệnh/, />Bắt đầu</]) assert.match(owner, label)
})

test('manufacturing sale record HTTP: a save that only drops or adds a line is logged with who saved it, no transfer and nothing used', async (t) => {
  const r = await basketShop(t)
  await r.as('loc')
  // No kiwi in this basket, then kiwi back after all: two saves that change the lines and use nothing.
  assert.equal(
    (
      await r.attempt('manufacturing.consumeProduction', {
        id: '0001',
        components: [],
        removed: ['kiwi:default'],
      })
    ).ok,
    true,
  )
  assert.equal(
    (
      await r.attempt('manufacturing.consumeProduction', {
        id: '0001',
        components: [{ productId: 'kiwi:default' }],
      })
    ).ok,
    true,
  )
  // Nothing was used, so neither save started the order.
  assert.equal((await r.fixture('manufacturing.getProduction', { id: '0001' })).state, 'confirmed')
  // Dropped again in the same save that records apples: the record of use keeps the drop beside it.
  assert.equal(
    (
      await r.attempt('manufacturing.consumeProduction', {
        id: '0001',
        removed: ['kiwi:default'],
        components: apple('2'),
      })
    ).ok,
    true,
  )
  const reports = (
    (await r.fixture('manufacturing.listConsumptionReports', { productionId: '0001' })) as unknown as Row[]
  )
    .map((report) => [
      String(report.id),
      (report.recordedBy as Row).id,
      report.pickingId == null ? null : String(report.pickingId).startsWith('0001:consume:'),
      (report.lines as Row[]).map((line) => [line.productId, line.quantity]),
      report.changes,
    ])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
    .map(([, ...rest]) => rest)
  const kiwi = [{ productId: 'kiwi:default', uomId: 'each' }]
  assert.deepEqual(reports, [
    ['loc', true, [['apple:default', '2']], { removed: kiwi, added: [] }],
    // Two saves with no transfer each keep their own row.
    ['loc', null, [], { removed: kiwi, added: [] }],
    ['loc', null, [], { removed: [], added: kiwi }],
  ])
  // The log keeps one record per transfer: a second one for the same transfer is refused, while
  // saves with no transfer each keep their own row.
  const adapter = r.app.adapter!
  const insert = (id: string, pickingId: string | null) =>
    adapter.all(
      adapter.name === 'postgres'
        ? `INSERT INTO manufacturing_consumption_report (id, "companyId", "productionId", "pickingId", "forSale", lines, "recordedAt") VALUES ($1, 'acme', '0001', $2, false, '[]', '2026-11-11T00:00:00.000Z')`
        : `INSERT INTO manufacturing_consumption_report (id, "companyId", "productionId", "pickingId", "forSale", lines, "recordedAt") VALUES (?, 'acme', '0001', ?, 0, '[]', '2026-11-11T00:00:00.000Z')`,
      [id, pickingId],
    )
  const [issued] = (await adapter.all(
    'SELECT "pickingId" FROM manufacturing_consumption_report WHERE "pickingId" IS NOT NULL',
  )) as Row[]
  await assert.rejects(() => insert('acme:report:again', String(issued!.pickingId)))
  await insert('acme:report:0001:lines:3', null)
  assert.equal(
    (
      (await adapter.all(
        'SELECT id FROM manufacturing_consumption_report WHERE "pickingId" IS NULL',
      )) as Row[]
    ).length,
    3,
  )
  const page = await (await r.app.client.get('/admin/manufacturing/orders/0001?lang=vi')).text()
  assert.ok(/Các lần báo số/.test(page), 'Các lần báo số on the order page')
  assert.ok(/Bỏ Kiwi/.test(page), 'Bỏ Kiwi on the order page')
  assert.ok(/Thêm Kiwi/.test(page), 'Thêm Kiwi on the order page')
  assert.ok(/Bỏ Kiwi · Táo: 2 Each/.test(page), 'Bỏ Kiwi · Táo: 2 Each on the order page')
  // The issue column shows no number for a save that issued nothing.
  assert.ok(!/>[^<]*0001:lines:/.test(page), 'no issue number is shown for a save that issued nothing')
})

test('manufacturing sale record HTTP: two saves that only change the lines at once each keep their row; none is dropped for the number the other took (T-16)', async (t) => {
  const r = await basketShop(t)
  await r.as('loc')
  const adapter = r.app.adapter!
  const unissued = async () =>
    (
      (await adapter.all(
        'SELECT id, "recordedBy", changes FROM manufacturing_consumption_report WHERE "pickingId" IS NULL ORDER BY id',
      )) as Row[]
    ).map((row) => [
      String(row.id),
      row.recordedBy,
      typeof row.changes === 'string' ? JSON.parse(row.changes) : row.changes,
    ])
  // Another save of the order took number 2 while this one counted one row before it, as two saves
  // in flight at once do: this save is numbered after it, not dropped.
  await adapter.all(
    adapter.name === 'postgres'
      ? `INSERT INTO manufacturing_consumption_report (id, "companyId", "productionId", "pickingId", "forSale", lines, "recordedAt") VALUES ('acme:report:0001:lines:2', 'acme', '0001', NULL, false, '[]', '2026-11-11T00:00:00.000Z')`
      : `INSERT INTO manufacturing_consumption_report (id, "companyId", "productionId", "pickingId", "forSale", lines, "recordedAt") VALUES ('acme:report:0001:lines:2', 'acme', '0001', NULL, 0, '[]', '2026-11-11T00:00:00.000Z')`,
    [],
  )
  const dropped = await r.attempt('manufacturing.consumeProduction', {
    id: '0001',
    components: [],
    removed: ['kiwi:default'],
  })
  assert.equal(dropped.ok, true, JSON.stringify(dropped))
  const kiwi = [{ productId: 'kiwi:default', uomId: 'each' }]
  assert.deepEqual(await unissued(), [
    ['acme:report:0001:lines:2', null, null],
    ['acme:report:0001:lines:3', 'loc', { removed: kiwi, added: [] }],
  ])
  // Two saves sent at once (on PostgreSQL, two connections): each one that went through has its row.
  const both = await Promise.all([
    r.attempt('manufacturing.consumeProduction', { id: '0001', components: [{ productId: 'kiwi:default' }] }),
    r.attempt('manufacturing.consumeProduction', { id: '0001', components: [], removed: ['apple:default'] }),
  ])
  const through = both.filter((result) => result.ok !== false).length
  for (const result of both)
    if (result.ok === false)
      assert.ok(Array.isArray(result.errors) && result.errors.length, JSON.stringify(result))
  assert.equal((await unissued()).length, 2 + through, JSON.stringify(both))
})

test('manufacturing sale record HTTP: pieces a caller posts are never logged; only a count the deployment checked is', async (t) => {
  const r = await basketShop(t)
  await r.as('lan')
  // The function called directly, as no screen posts it: a count of its own beside each total.
  for (const [consumed, countedPieces] of [
    ['1', 'abc'],
    ['2', '7'],
  ])
    assert.equal(
      (
        await r.attempt('manufacturing.consumeProduction', {
          id: 'sale:l-lan',
          components: [{ productId: 'apple:default', consumed, countedPieces }],
          reportedBy: 'hung',
        })
      ).ok,
      true,
    )
  const reports = (await r.fixture('manufacturing.listConsumptionReports', {
    productionId: 'sale:l-lan',
  })) as unknown as Row[]
  assert.deepEqual(
    reports.flatMap((report) => (report.lines as Row[]).map((line) => [line.quantity, line.pieces])),
    [
      ['1', null],
      ['1', null],
    ],
  )
})

test('manufacturing sale record: only a whole count under the key of the deployment is a count of pieces', () => {
  assert.deepEqual(
    ['40', '0', '2.5', '-3', 'abc', '', 40].map((value) => countedPiecesOf({ [COUNTED_PIECES]: value })),
    ['40', '0', null, null, null, null, null],
  )
  assert.equal(countedPiecesOf({ countedPieces: '40' }), null)
})
