import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  compose,
  confirmManualMigration,
  migrateOne,
  planMigration,
  renderSql,
  schemaFromManifest,
} from '@ketvietlab/ketjs'
import type { Adapter, Row } from '@ketvietlab/ketjs'
import { migrateProductionWithoutBom } from '../packages/ketsuite/src/modules/manufacturing/without-bom-migration.ts'
import { boot } from './fixtures/sale/commerce.ts'
import { legacyModules } from './fixtures/legacy-modules.ts'

/**
 * M11, the BOM as a default (owner 10-11-2026): a gift basket is rarely made as its BOM says, and most
 * baskets have none. Lines are added, dropped and swapped on the order while nothing of them is used,
 * an order is made without a BOM, and a sale of a product listed as made to order drafts one.
 */
const fruitShop = async (t: Parameters<typeof boot>[0]) => {
  const r = await boot(t)
  await r.save('stock.saveWarehouse', { id: 'hcm', name: 'HCM', code: 'HCM' })
  await r.save('stock.saveLocation', { id: 'production', name: 'Sản xuất', usage: 'production' })
  await r.save('stock.saveLocation', { id: 'count', name: 'Kiểm kê', usage: 'inventory' })
  await r.save('partner.savePartner', { id: 'buyer', kind: 'company', name: 'Buyer' })
  await r.save('partner.grantRole', { id: 'buyer-role', partnerId: 'buyer', role: 'customer' })
  for (const [id, name, stock] of [
    ['apple', 'Táo', '50'],
    ['pear', 'Lê', '50'],
    ['kiwi', 'Kiwi', '10'],
    ['ribbon', 'Ruy băng', '20'],
    ['basket', 'Giỏ quà GQ-01', null],
    ['gift', 'Giỏ quà GQ-02', null],
    ['soap', 'Giỏ xà phòng', null],
    ['loose', 'Táo lẻ', null],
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
  const attempt = async (fn: string, input: Row) => (await r.app.client.call<Row>(fn, input)).value
  const lines = async (id: string) =>
    (await r.call('manufacturing.getConsumption', { id })).components as Row[]
  const order = (id: string, extra: Row) => ({
    id,
    name: `HCM/SX/${id}`,
    productQty: '1',
    productUomId: 'each',
    sourceLocationId: 'hcm:stock',
    productionLocationId: 'production',
    destinationLocationId: 'hcm:stock',
    scheduledStart: '2026-11-11T01:00:00.000Z',
    ...extra,
  })
  return { ...r, attempt, lines, order }
}

test('manufacturing soft BOM HTTP: lines are added, dropped and swapped while unused; used lines and the product itself are refused', async (t) => {
  const r = await fruitShop(t)
  await r.save('manufacturing.saveWorkCenter', { id: 'pack', code: 'PACK', name: 'Đóng giỏ', capacity: '1' })
  // A flexible BOM only starts the order's lines (M12); one that warns or blocks keeps them (Q18,
  // manufacturing-actual-materials-http).
  await r.save('manufacturing.saveBom', {
    id: 'gq01',
    code: 'GQ-01',
    productId: 'basket:default',
    productQty: '1',
    productUomId: 'each',
    consumption: 'flexible',
    lines: [
      { id: 'gq01-apple', productId: 'apple:default', productQty: '2', productUomId: 'each' },
      { id: 'gq01-pear', productId: 'pear:default', productQty: '1', productUomId: 'each' },
    ],
    operations: [
      { id: 'gq01-pack', name: 'Đóng giỏ', workCenterId: 'pack', durationExpected: 10, sequence: 1 },
    ],
  })
  await r.save('manufacturing.saveProduction', r.order('0007', { bomId: 'gq01' }))
  await r.save('manufacturing.confirmProduction', { id: '0007', version: 1 })
  await r.save('manufacturing.consumeProduction', {
    id: '0007',
    components: [{ productId: 'apple:default', consumed: '2' }],
  })

  // The customer wants no pear but kiwi: the pear line takes kiwi on the order page's grid.
  const path = '/admin/manufacturing/orders/0007?lang=vi'
  const post = (components: Row, lang = 'vi') =>
    r.app.client.post(
      path.replace('lang=vi', `lang=${lang}`),
      new URLSearchParams({ action: 'consume', components: JSON.stringify(components) }),
      { headers: { 'content-type': 'application/x-www-form-urlencoded' }, redirect: 'manual' },
    )
  const swapped = await post({
    added: [],
    updated: [{ id: 'pear:default', values: { productId: 'kiwi:default', consumed: 3 } }],
    removed: [],
    order: null,
  })
  assert.equal(swapped.status, 303)
  const after = await r.lines('0007')
  assert.deepEqual(
    after.map((line) => [line.productId, line.need, line.consumed, line.extra]),
    [
      ['apple:default', '2', '2', false],
      ['kiwi:default', '0', '3', true],
    ],
  )
  // The pear the order held is let go of.
  const pearMove = (await r.app.adapter!.all(
    'SELECT state FROM stock_move WHERE "productId" = \'pear:default\' AND "pickingId" = \'0007:components\'',
  )) as Row[]
  assert.deepEqual(
    pearMove.map((move) => move.state),
    ['cancel'],
  )
  // Using the added line further is never over the BOM, and is not reported as overuse.
  const more = await r.attempt('manufacturing.consumeProduction', {
    id: '0007',
    components: [{ productId: 'kiwi:default', consumed: '5' }],
  })
  assert.equal(more.ok, true)
  assert.deepEqual(more.overused, [])

  // A line added with nothing used yet stays as a line needing nothing, and may go again.
  assert.equal(
    (
      await r.attempt('manufacturing.consumeProduction', {
        id: '0007',
        components: [{ productId: 'ribbon:default' }],
      })
    ).ok,
    true,
  )
  assert.deepEqual(
    (await r.lines('0007')).find((line) => line.productId === 'ribbon:default'),
    {
      productId: 'ribbon:default',
      uomId: 'each',
      moveId: null,
      need: '0',
      consumed: '0',
      returned: '0',
      scrapped: '0',
      remaining: '0',
      extra: true,
      short: '0',
      recorded: false,
    },
  )
  // A retried add answers as before.
  assert.equal(
    (
      await r.attempt('manufacturing.consumeProduction', {
        id: '0007',
        components: [{ productId: 'ribbon:default' }],
      })
    ).ok,
    true,
  )
  assert.equal((await r.lines('0007')).filter((line) => line.productId === 'ribbon:default').length, 1)
  assert.equal(
    (
      await r.attempt('manufacturing.consumeProduction', {
        id: '0007',
        components: [],
        removed: ['ribbon:default'],
      })
    ).ok,
    true,
  )
  assert.equal(
    (await r.lines('0007')).some((line) => line.productId === 'ribbon:default'),
    false,
  )

  // A line something was recorded against is neither dropped nor swapped, in the reader's language.
  const dropped = await post({ added: [], updated: [], removed: ['apple:default'], order: null })
  assert.equal(dropped.status, 200)
  assert.match(await dropped.text(), /Táo: đã ghi tiêu hao nên không bỏ hay đổi sản phẩm được\./)
  const swappedUsed = await post(
    {
      added: [],
      updated: [{ id: 'apple:default', values: { productId: 'pear:default' } }],
      removed: [],
      order: null,
    },
    'en',
  )
  assert.equal(swappedUsed.status, 200)
  assert.match(await swappedUsed.text(), /Táo: use is already recorded, so it cannot be dropped or swapped\./)
  const refusedDrop = await r.attempt('manufacturing.consumeProduction', {
    id: '0007',
    components: [],
    removed: ['kiwi:default'],
  })
  assert.deepEqual(
    (refusedDrop.errors as Row[]).map((error) => error.code),
    ['manufacturing.error.componentUsed'],
  )
  assert.deepEqual(
    (await r.lines('0007')).map((line) => line.productId),
    ['apple:default', 'kiwi:default'],
  )

  // The basket never goes into itself, and nothing of a refused post is kept.
  const itself = await r.attempt('manufacturing.consumeProduction', {
    id: '0007',
    components: [
      { productId: 'ribbon:default', consumed: '1' },
      { productId: 'basket:default', consumed: '1' },
    ],
  })
  assert.deepEqual(
    (itself.errors as Row[]).map((error) => error.code),
    ['manufacturing.error.componentProduct'],
  )
  assert.equal(
    (await r.lines('0007')).some((line) => line.productId === 'ribbon:default'),
    false,
  )

  // The page offers the lines to edit: a used line keeps its product and cannot be removed.
  const page = await (await r.app.client.get(path)).text()
  assert.ok(/keptField(?:&quot;|"):(?:&quot;|")used/.test(page), 'a used line cannot be removed')
  assert.ok(/lockedBy(?:&quot;|"):(?:&quot;|")productLocked/.test(page), 'a locked line keeps its product')
  // Apples were used: their line keeps its product (sorted keys put `productLocked` before `used`).
  assert.ok(
    /(?:&quot;|")id(?:&quot;|"):(?:&quot;|")apple:default(?:&quot;|"),[^}]*productLocked(?:&quot;|"):true[^}]*used(?:&quot;|"):true/.test(
      page,
    ),
    'a used line keeps its product',
  )

  // The order with its operation still closes as before.
  const production = await r.call('manufacturing.getProduction', { id: '0007' })
  for (const work of production.workOrders as Row[]) {
    await r.save('manufacturing.startWorkOrder', { id: work.id, version: work.version })
    const started = ((await r.call('manufacturing.getProduction', { id: '0007' })).workOrders as Row[])[0]!
    await r.save('manufacturing.finishWorkOrder', { id: started.id, version: started.version })
  }
  const current = await r.call('manufacturing.getProduction', { id: '0007' })
  await r.save('manufacturing.completeProduction', { id: '0007', version: current.version })
  assert.equal((await r.call('manufacturing.getProduction', { id: '0007' })).state, 'done')
})

test('manufacturing soft BOM HTTP: a line picked on its component move, as the shop floor channel records use, is kept', async (t) => {
  const r = await fruitShop(t)
  await r.save('manufacturing.saveBom', {
    id: 'gq01',
    code: 'GQ-01',
    productId: 'basket:default',
    productQty: '1',
    productUomId: 'each',
    consumption: 'flexible',
    lines: [
      { id: 'gq01-apple', productId: 'apple:default', productQty: '2', productUomId: 'each' },
      { id: 'gq01-pear', productId: 'pear:default', productQty: '1', productUomId: 'each' },
    ],
  })
  await r.save('manufacturing.saveProduction', r.order('0009', { bomId: 'gq01' }))
  await r.save('manufacturing.confirmProduction', { id: '0009', version: 1 })
  // The channel picks the pear on the order's component move; the order itself has recorded nothing.
  const pear = (await r.lines('0009')).find((line) => line.productId === 'pear:default')!
  assert.deepEqual([pear.consumed, pear.recorded], ['0', false])
  await r.save('stock.saveMoveLine', { id: 'pear-picked', moveId: pear.moveId, quantity: '1', picked: true })
  assert.deepEqual(
    (await r.lines('0009')).map((line) => [line.productId, line.consumed, line.recorded]),
    [
      ['apple:default', '0', false],
      ['pear:default', '0', true],
    ],
  )
  const dropped = await r.attempt('manufacturing.consumeProduction', {
    id: '0009',
    components: [],
    removed: ['pear:default'],
  })
  assert.deepEqual(
    (dropped.errors as Row[]).map((error) => error.code),
    ['manufacturing.error.componentUsed'],
  )
  // The apple line, held but not picked, still goes.
  assert.equal(
    (
      await r.attempt('manufacturing.consumeProduction', {
        id: '0009',
        components: [],
        removed: ['apple:default'],
      })
    ).ok,
    true,
  )
  assert.deepEqual(
    (await r.lines('0009')).map((line) => line.productId),
    ['pear:default'],
  )
  // The grid keeps the picked line as used.
  const page = (await (await r.app.client.get('/admin/manufacturing/orders/0009?lang=vi')).text()).replace(
    /&quot;/g,
    '"',
  )
  assert.match(page, /"productId":"pear:default"[^{}]*"used":true/)
})

test('manufacturing soft BOM HTTP: an order without a BOM is planned, confirmed with no operations, records use and closes', async (t) => {
  const r = await fruitShop(t)
  await r.save('manufacturing.saveProduction', r.order('0008', { productId: 'gift:default' }))
  const planned = await r.call('manufacturing.getProduction', { id: '0008' })
  assert.deepEqual([planned.bomId, planned.productId, planned.state], [null, 'gift:default', 'draft'])
  // With neither a BOM nor a product there is nothing to make.
  const missing = await r.attempt('manufacturing.saveProduction', r.order('0009', {}))
  assert.deepEqual(
    (missing.errors as Row[]).map((error) => error.code),
    ['manufacturing.error.required'],
  )

  await r.save('manufacturing.confirmProduction', { id: '0008', version: 1 })
  const confirmed = await r.call('manufacturing.getProduction', { id: '0008' })
  assert.equal(confirmed.state, 'confirmed')
  assert.deepEqual(confirmed.workOrders, [])
  assert.deepEqual(await r.lines('0008'), [])
  // The page offers the empty grid to add lines to.
  const page = await (await r.app.client.get('/admin/manufacturing/orders/0008?lang=vi')).text()
  assert.match(page, /id="manufacturing-order-components"/)

  await r.save('manufacturing.consumeProduction', {
    id: '0008',
    components: [
      { productId: 'apple:default', consumed: '4' },
      { productId: 'ribbon:default', consumed: '1' },
    ],
  })
  assert.deepEqual(
    (await r.lines('0008')).map((line) => [line.productId, line.need, line.consumed, line.extra]),
    [
      ['apple:default', '0', '4', true],
      ['ribbon:default', '0', '1', true],
    ],
  )
  const current = await r.call('manufacturing.getProduction', { id: '0008' })
  await r.save('manufacturing.completeProduction', { id: '0008', version: current.version })
  const done = await r.call('manufacturing.getProduction', { id: '0008' })
  assert.deepEqual([done.state, done.quantityProduced], ['done', '1'])

  // The create form takes the product alone.
  const created = await r.app.client.post(
    '/admin/manufacturing/new?lang=vi',
    new URLSearchParams({
      name: 'HCM/SX/0010',
      productId: 'gift:default',
      bomId: '',
      productQty: '2',
      productUomId: 'each',
      sourceLocationId: 'hcm:stock',
      productionLocationId: 'production',
      destinationLocationId: 'hcm:stock',
      scheduledStart: '2026-11-11T08:00',
    }),
    { headers: { 'content-type': 'application/x-www-form-urlencoded' }, redirect: 'manual' },
  )
  assert.equal(created.status, 303)
  const listed = (await r.call('manufacturing.listProductions', {})) as unknown as Row[]
  const made = listed.find((row) => row.name === 'HCM/SX/0010')!
  assert.deepEqual([made.productId, made.productQty], ['gift:default', '2'])
  assert.equal((await r.call('manufacturing.getProduction', { id: made.id })).bomId, null)
})

test('manufacturing soft BOM HTTP: a sale of a product made to order without a BOM drafts an order without one', async (t) => {
  const r = await fruitShop(t)
  // The soap basket has a BOM in use that does not make to order; the gift basket has none.
  await r.save('manufacturing.saveBom', {
    id: 'soap-bom',
    code: 'SOAP',
    productId: 'soap:default',
    productQty: '1',
    productUomId: 'each',
    toOrder: false,
    lines: [{ id: 'soap-apple', productId: 'apple:default', productQty: '1', productUomId: 'each' }],
  })
  await r.save('manufacturing.saveBom', {
    id: 'basket-bom',
    code: 'GQ-01',
    productId: 'basket:default',
    productQty: '1',
    productUomId: 'each',
    toOrder: true,
    lines: [{ id: 'basket-apple', productId: 'apple:default', productQty: '2', productUomId: 'each' }],
  })
  // The list is kept behind the settings gear, a product a row.
  const settings = '/admin/manufacturing/make-to-order?lang=vi'
  const shown = await (await r.app.client.get(settings)).text()
  assert.match(shown, /Sản phẩm làm theo đơn/)
  assert.match(shown, /id="manufacturing-make-to-order-grid"/)
  const saved = await r.app.client.post(
    settings,
    new URLSearchParams({
      action: 'save',
      products: JSON.stringify({
        added: [
          { id: 'n1', values: { productId: 'gift:default' } },
          { id: 'n2', values: { productId: 'soap:default' } },
          { id: 'n3', values: { productId: 'ribbon:default' } },
        ],
        updated: [],
        removed: [],
        order: null,
      }),
    }),
    { headers: { 'content-type': 'application/x-www-form-urlencoded' }, redirect: 'manual' },
  )
  assert.equal(saved.status, 303)
  await r.save('manufacturing.saveMakeToOrder', { removed: ['ribbon:default'], added: ['gift:default'] })
  assert.deepEqual(
    ((await r.call('manufacturing.listMakeToOrder', {})) as unknown as Row[]).map((row) => row.productId),
    ['gift:default', 'soap:default'],
  )

  await r.save('sale.createOrder', { id: 'so', partnerId: 'buyer', warehouseId: 'hcm' })
  for (const [id, productId] of [
    ['l-gift', 'gift:default'],
    ['l-soap', 'soap:default'],
    ['l-basket', 'basket:default'],
    ['l-loose', 'loose:default'],
  ] as const)
    await r.save('sale.addLine', { id, orderId: 'so', productId, productUomId: 'each', productUomQty: '2' })
  await r.save('sale.confirmOrder', { id: 'so' })
  const drafted = ((await r.call('manufacturing.listProductions', {})) as unknown as Row[])
    .map((row) => String(row.id))
    .sort()
  // Listed without a BOM: no BOM. Listed with one in use: that BOM. A BOM making to order: as before.
  // Neither listed nor making to order: no order.
  assert.deepEqual(drafted, ['sale:l-basket', 'sale:l-gift', 'sale:l-soap'])
  const bomOf = async (id: string) => (await r.call('manufacturing.getProduction', { id })).bomId
  assert.deepEqual(
    [await bomOf('sale:l-gift'), await bomOf('sale:l-soap'), await bomOf('sale:l-basket')],
    [null, 'soap-bom', 'basket-bom'],
  )
  const gift = await r.call('manufacturing.getProduction', { id: 'sale:l-gift' })
  assert.deepEqual([gift.state, gift.orderSource, gift.productQty], ['draft', 'sale', '2'])
  await r.save('manufacturing.confirmProduction', { id: 'sale:l-gift', version: gift.version })
  assert.deepEqual((await r.call('manufacturing.getProduction', { id: 'sale:l-gift' })).workOrders, [])
  assert.deepEqual(await r.lines('sale:l-gift'), [])

  // A changed sale resizes the draft and keeps it without a BOM.
  await r.save('sale.createOrder', { id: 'so2', partnerId: 'buyer', warehouseId: 'hcm' })
  await r.save('sale.addLine', {
    id: 'l2-gift',
    orderId: 'so2',
    productId: 'gift:default',
    productUomId: 'each',
    productUomQty: '1',
  })
  await r.save('sale.confirmOrder', { id: 'so2' })
  const changed = await r.call('sale.applyLineGrid', {
    id: 'so2',
    expectedRevision: (await r.call('sale.getOrder', { id: 'so2' })).revision,
    changes: {
      added: [],
      updated: [{ id: 'l2-gift', values: { productUomQty: 3 } }],
      removed: [],
      order: null,
    },
  })
  assert.equal(changed.ok, true, JSON.stringify(changed))
  const resized = await r.call('manufacturing.getProduction', { id: 'sale:l2-gift' })
  assert.deepEqual([resized.productQty, resized.bomId], ['3', null])
})

test('manufacturing soft BOM HTTP: only goods in use are made to order or planned without a BOM, and the list changes only with its grant', async (t) => {
  const r = await fruitShop(t)
  const current = await r.call('product.templateModalContext', { id: 'loose', locale: 'vi' })
  await r.save('product.archiveTemplate', {
    id: 'loose',
    active: false,
    confirmed: true,
    reason: 'Ngừng bán',
    expectedRevisionId: ((current.data as Row).record as Row).revisionId,
  })
  // The list refuses an archived product with its own words, not a component's.
  const listed = await r.attempt('manufacturing.saveMakeToOrder', { added: ['loose:default'] })
  assert.deepEqual(
    (listed.errors as Row[]).map((error) => error.code),
    ['manufacturing.error.makeToOrderProduct'],
  )
  const settings = '/admin/manufacturing/make-to-order'
  const grid = (productId: string) =>
    new URLSearchParams({
      action: 'save',
      products: JSON.stringify({
        added: [{ id: 'n1', values: { productId } }],
        updated: [],
        removed: [],
        order: null,
      }),
    })
  const form = {
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    redirect: 'manual' as const,
  }
  for (const [lang, words] of [
    ['vi', /Không thêm được Táo lẻ vào danh sách làm theo đơn: chỉ hàng hoá đang dùng\./],
    ['en', /Táo lẻ cannot be made to order: only goods in use can\./],
  ] as const) {
    const refused = await r.app.client.post(`${settings}?lang=${lang}`, grid('loose:default'), form)
    assert.equal(refused.status, 200, lang)
    const body = await refused.text()
    assert.match(body, words, lang)
    assert.doesNotMatch(body, /nguyên liệu của lệnh|component of this order/, lang)
  }
  // An order without a BOM is not planned for an archived product either.
  const planned = await r.attempt(
    'manufacturing.saveProduction',
    r.order('0010', { productId: 'loose:default', bomId: null }),
  )
  assert.deepEqual(
    (planned.errors as Row[]).map((error) => [error.field, error.code]),
    [['productId', 'manufacturing.error.invalid']],
  )
  // Nor for one whose template is archived while its variant row still reads active, as data from
  // before archiving variants with their template does.
  await r.app.adapter!.run(
    `UPDATE product_template SET active = ${process.env.KET_COMMERCE_PG ? 'false' : '0'} WHERE id = 'soap'`,
  )
  const stale = await r.attempt(
    'manufacturing.saveProduction',
    r.order('0011', { productId: 'soap:default', bomId: null }),
  )
  assert.deepEqual(
    (stale.errors as Row[]).map((error) => [error.field, error.code]),
    [['productId', 'manufacturing.error.invalid']],
  )

  // Mai may read the list but not change it.
  await r.fixture('user.createUser', {
    id: 'mai',
    login: 'mai',
    password: 'correct horse',
    name: 'Lê Thị Mai',
    defaultCompanyId: 'acme',
  })
  await r.fixture('user.grantCompany', { id: 'mai:acme', userId: 'mai', companyId: 'acme' })
  await r.fixture('user.saveRole', { id: 'reader-role', name: 'Reader' })
  await r.fixture('user.grantFunction', {
    id: 'reader-role:manufacturing.listMakeToOrder',
    roleId: 'reader-role',
    fnKey: 'manufacturing.listMakeToOrder',
  })
  await r.fixture('user.assignRole', { id: 'mai:role', userId: 'mai', roleId: 'reader-role' })
  await r.app.client.logout()
  await r.app.client.login({ login: 'mai', password: 'correct horse' })
  assert.equal((await r.app.client.get(`${settings}?lang=vi`)).status, 200)
  const forbidden = await r.app.client.post(`${settings}?lang=vi`, grid('gift:default'), form)
  assert.equal(forbidden.status, 403)
  assert.deepEqual(
    ((await r.fixture('manufacturing.listMakeToOrder', {})) as unknown as Row[]).map((row) => row.productId),
    [],
  )
})

/**
 * A database from before M11: `bomId` declared NOT NULL and the M11 tables not there yet. `declare`
 * rewrites the SQLite declaration of the order table, for a declaration the migration does not know.
 */
const legacyDatabase = async (r: Awaited<ReturnType<typeof fruitShop>>, declare = (ddl: string) => ddl) => {
  await r.save('manufacturing.saveBom', {
    id: 'gq01',
    code: 'GQ-01',
    productId: 'basket:default',
    productQty: '1',
    productUomId: 'each',
    lines: [{ id: 'gq01-apple', productId: 'apple:default', productQty: '2', productUomId: 'each' }],
  })
  await r.save('manufacturing.saveProduction', r.order('0001', { bomId: 'gq01' }))
  const before = await r.app.adapter!.all('SELECT * FROM manufacturing_production')
  const old = legacyModules(
    r.deployment.modules.map((module) => {
      if (typeof module === 'string' || module.name !== 'manufacturing') return module
      const {
        AddedComponent: _added,
        MakeToOrder: _listed,
        ConsumptionReport: _reports,
        ...legacyModels
      } = module.models!
      const {
        'manufacturing.AddedComponent': _addedRelations,
        'manufacturing.MakeToOrder': _listedRelations,
        'manufacturing.ConsumptionReport': _reportRelations,
        ...legacyRelations
      } = module.relations ?? {}
      const production = module.models!.Production!
      const { short: _short, ...linkFields } = module.models!.ProductionMove!.fields
      return {
        ...module,
        relations: legacyRelations,
        models: {
          ...legacyModels,
          Production: { ...production, fields: { ...production.fields, bomId: 'ref:manufacturing.Bom' } },
          ProductionMove: { ...module.models!.ProductionMove!, fields: linkFields },
        },
      }
    }),
  )
  const legacy = compose(old, { headless: true, companies: true })
  await r.app.adapter!.tx(async (tx) => {
    if (tx.name === 'postgres') {
      await tx.exec('ALTER TABLE manufacturing_production ALTER COLUMN "bomId" SET NOT NULL')
    } else {
      const table = schemaFromManifest(legacy).tables.manufacturing_production!
      const columns = Object.keys(table.columns)
        .map((field) => `"${field}"`)
        .join(', ')
      const indexes = await tx.all(
        "SELECT sql FROM sqlite_master WHERE tbl_name = 'manufacturing_production' AND type = 'index' AND sql IS NOT NULL",
      )
      for (const sql of renderSql(
        [
          {
            op: 'CREATE_TABLE',
            table: 'manufacturing_production_legacy',
            columns: table.columns,
            destructive: false,
          },
        ],
        tx,
      ))
        await tx.exec(declare(sql))
      await tx.exec(
        `INSERT INTO manufacturing_production_legacy (${columns}) SELECT ${columns} FROM manufacturing_production`,
      )
      await tx.exec('DROP TABLE manufacturing_production')
      await tx.exec('ALTER TABLE manufacturing_production_legacy RENAME TO manufacturing_production')
      for (const row of indexes) await tx.exec(String(row.sql))
    }
    await tx.exec('DROP TABLE manufacturing_added_component')
    await tx.exec('DROP TABLE manufacturing_make_to_order')
    // Before each record of use was logged with who reported it (T-5).
    await tx.exec('DROP TABLE manufacturing_consumption_report')
    // Before a record used below zero kept what it lacked (T-4).
    await tx.exec('ALTER TABLE manufacturing_production_move DROP COLUMN "short"')
    await confirmManualMigration(tx, legacy)
  })
  return { before, target: compose(r.deployment.modules, { headless: true, companies: true }) }
}

/** Whether a record of use may have no transfer, and whether it keeps the lines it changed. */
const reportColumns = async (adapter: Adapter) =>
  (adapter.name === 'postgres'
    ? await adapter.all(
        "SELECT column_name AS name, is_nullable AS nullable FROM information_schema.columns WHERE table_name = 'manufacturing_consumption_report' ORDER BY ordinal_position",
      )
    : (await adapter.all('PRAGMA table_info("manufacturing_consumption_report")')).map((row) => ({
        name: row.name,
        nullable: Number(row.notnull) ? 'NO' : 'YES',
      }))
  )
    .filter((row) => ['pickingId', 'changes'].includes(String(row.name)))
    .map((row) => [String(row.name), String(row.nullable)])

test('manufacturing soft BOM HTTP: a database from before takes orders without a BOM once migrated, twice in a row', async (t) => {
  const r = await fruitShop(t)
  const { before, target } = await legacyDatabase(r)
  // The schema cannot drop NOT NULL by itself.
  await assert.rejects(() => migrateOne(r.app.adapter!, target), /hand-written data migration/)
  assert.equal((await migrateProductionWithoutBom(r.app.adapter!, target)).state, 'applied')
  assert.equal((await migrateProductionWithoutBom(r.app.adapter!, target)).state, 'already-applied')
  assert.deepEqual(await r.app.adapter!.all('SELECT * FROM manufacturing_production'), before)
  await r.save('manufacturing.saveProduction', r.order('0002', { productId: 'gift:default' }))
  assert.equal((await r.call('manufacturing.getProduction', { id: '0002' })).bomId, null)
  // The log of records of use is there too.
  // PostgreSQL answers with its own array type, so only the count is compared.
  assert.equal((await r.app.adapter!.all('SELECT * FROM manufacturing_consumption_report')).length, 0)
  // A save that only changes the lines is logged with no transfer, beside the lines it changed.
  assert.deepEqual(await reportColumns(r.app.adapter!), [
    ['pickingId', 'YES'],
    ['changes', 'YES'],
  ])
  assert.deepEqual(await migrateOne(r.app.adapter!, target), [])
})

test('manufacturing soft BOM HTTP: a BOM column declared as the migration does not know is refused, not confirmed', async (t) => {
  if (process.env.KET_COMMERCE_PG) return t.skip('SQLite rebuilds the table from its declaration')
  const r = await fruitShop(t)
  // Still NOT NULL, but not written as `"bomId" TEXT NOT NULL`.
  const { before, target } = await legacyDatabase(r, (ddl) =>
    ddl.replace(/("bomId"\s+TEXT)\s+NOT NULL/u, '$1 /* from before */ NOT NULL'),
  )
  await assert.rejects(
    () => migrateProductionWithoutBom(r.app.adapter!, target),
    /Unsupported Manufacturing BOM column declaration/,
  )
  // Nothing changed: the column still refuses null and the marker is still the old one.
  const column = (await r.app.adapter!.all('PRAGMA table_info("manufacturing_production")')).find(
    (row) => row.name === 'bomId',
  )
  assert.equal(Number(column?.notnull), 1)
  assert.deepEqual(await r.app.adapter!.all('SELECT * FROM manufacturing_production'), before)
  await assert.rejects(() => migrateOne(r.app.adapter!, target), /hand-written data migration/)
})

test('manufacturing soft BOM HTTP: a database migrated with the records of use as T-5 made them is refused, not half migrated', async (t) => {
  const r = await fruitShop(t)
  // T-5 logged every record with its transfer and nothing of the lines it changed (#2249 review, F4).
  const t5 = legacyModules(
    r.deployment.modules.map((module) => {
      if (typeof module === 'string' || module.name !== 'manufacturing') return module
      const report = module.models!.ConsumptionReport!
      const { changes: _changes, ...fields } = report.fields
      return {
        ...module,
        models: {
          ...module.models,
          ConsumptionReport: { ...report, fields: { ...fields, pickingId: 'text' } },
        },
      }
    }),
  )
  const before = compose(t5, { headless: true, companies: true })
  await r.app.adapter!.tx(async (tx) => {
    await tx.exec('DROP TABLE manufacturing_consumption_report')
    const shape = schemaFromManifest(before)
    const without = structuredClone(shape)
    delete without.tables.manufacturing_consumption_report
    for (const sql of renderSql(planMigration(without, shape), tx)) await tx.exec(sql)
    await confirmManualMigration(tx, before)
  })
  assert.deepEqual(await reportColumns(r.app.adapter!), [['pickingId', 'NO']])
  const target = compose(r.deployment.modules, { headless: true, companies: true })
  // Letting the transfer go is a column taking null, which the schema cannot do by itself.
  await assert.rejects(
    () => migrateProductionWithoutBom(r.app.adapter!, target),
    /hand-written data migration/,
  )
  // Nothing changed: the transfer is still required, there is nowhere to keep changes, and the
  // marker is still the one T-5 left.
  assert.deepEqual(await reportColumns(r.app.adapter!), [['pickingId', 'NO']])
  assert.equal((await migrateProductionWithoutBom(r.app.adapter!, before)).state, 'already-applied')
})
