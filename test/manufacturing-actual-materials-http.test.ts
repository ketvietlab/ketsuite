import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Row } from '@ketvietlab/ketjs'
import { boot } from './fixtures/sale/commerce.ts'

/**
 * M12 (owner 01-12-2026), the materials an order really used, on its page:
 * - Q18: what is typed replaces the BOM on the order only. An order without a BOM or under a flexible
 *   one starts its lines from the BOM, already filled in, and may change them; under a BOM that warns
 *   or blocks, a line it gave keeps its product.
 * - Q22 (owner 04-12-2026): under any policy a material may be added and an unused line dropped; an
 *   added line is judged by neither Warn nor Block.
 * - Q20: sales reads the production orders and records use only on the orders of sales it is the
 *   salesperson of; a sales lead on every order of a sale that names a salesperson. BOMs, operations,
 *   costs and lot tracing stay closed to sales.
 */

const password = 'correct horse'

const shop = async (t: Parameters<typeof boot>[0]) => {
  const r = await boot(t)
  await r.save('stock.saveWarehouse', { id: 'hcm', name: 'HCM', code: 'HCM' })
  await r.save('stock.saveLocation', { id: 'production', name: 'Sản xuất', usage: 'production' })
  await r.save('stock.saveLocation', { id: 'count', name: 'Kiểm kê', usage: 'inventory' })
  await r.save('partner.savePartner', { id: 'buyer', kind: 'company', name: 'Buyer' })
  await r.save('partner.grantRole', { id: 'buyer-role', partnerId: 'buyer', role: 'customer' })
  for (const [id, name, stock] of [
    ['apple', 'Táo', '50'],
    ['kiwi', 'Kiwi', '50'],
    ['pear', 'Lê', '50'],
    ['basket', 'Giỏ quà GQ-01', null],
    ['jam', 'Mứt', null],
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
  const lines = (bom: string) => [
    { id: `${bom}-apple`, productId: 'apple:default', productQty: '2', productUomId: 'each' },
    { id: `${bom}-kiwi`, productId: 'kiwi:default', productQty: '1', productUomId: 'each' },
  ]
  // The basket's BOM is flexible; the jam's blocks.
  await r.save('manufacturing.saveBom', {
    id: 'gq01',
    code: 'GQ-01',
    productId: 'basket:default',
    productQty: '1',
    productUomId: 'each',
    consumption: 'flexible',
    lines: lines('gq01'),
  })
  await r.save('manufacturing.saveBom', {
    id: 'jam',
    code: 'JAM',
    productId: 'jam:default',
    productQty: '1',
    productUomId: 'each',
    consumption: 'strict',
    lines: lines('jam'),
  })
  await r.save('manufacturing.saveMakeToOrder', { added: ['basket:default'] })
  // The Commerce bundles the sales roles hold for production orders (Q20).
  const salesBundles = ['manufacturing.sale-record', 'manufacturing_backend.view', 'product.view', 'uom.view']
  for (const [role, bundleKeys] of [
    ['sales', salesBundles],
    ['lead', [...salesBundles, 'manufacturing.sale-record-all']],
  ] as const) {
    await r.fixture('user.saveRole', { id: role, name: role })
    const revision = ((await r.call('user.authorizationState', {})) as Row).revision
    await r.save('user.setRoleBundles', {
      roleId: role,
      bundleKeys,
      reason: 'M12 sales recording',
      expectedAuthorizationRevision: revision,
      idempotencyKey: `${role}-bundles`,
    })
  }
  for (const [id, name, role] of [
    ['lan', 'Lê Thị Lan', 'sales'],
    ['tam', 'Đỗ Văn Tâm', 'sales'],
    ['minh', 'Phạm Quang Minh', 'lead'],
  ] as const) {
    await r.fixture('user.createUser', { id, login: id, password, name, defaultCompanyId: 'acme' })
    await r.fixture('user.grantCompany', { id: `${id}:acme`, userId: id, companyId: 'acme' })
    await r.fixture('user.assignRole', { id: `${id}:role`, userId: id, roleId: role })
  }
  // Lan sold one basket, Tâm another, and a third sale names no salesperson.
  for (const [sale, seller] of [
    ['so-lan', 'lan'],
    ['so-tam', 'tam'],
    ['so-none', null],
  ] as const) {
    await r.save('sale.createOrder', { id: sale, partnerId: 'buyer', warehouseId: 'hcm', userId: seller })
    await r.save('sale.addLine', {
      id: `l-${sale}`,
      orderId: sale,
      productId: 'basket:default',
      productUomId: 'each',
      productUomQty: '1',
    })
    await r.save('sale.confirmOrder', { id: sale })
  }
  // The floor planned jam by hand, under the blocking BOM.
  await r.save('manufacturing.saveProduction', {
    id: 'jam-mo',
    name: 'HCM/SX/0201',
    bomId: 'jam',
    productQty: '1',
    productUomId: 'each',
    sourceLocationId: 'hcm:stock',
    productionLocationId: 'production',
    destinationLocationId: 'hcm:stock',
    scheduledStart: '2026-12-02T01:00:00.000Z',
  })
  for (const id of ['sale:l-so-lan', 'sale:l-so-tam', 'sale:l-so-none', 'jam-mo'])
    await r.save('manufacturing.confirmProduction', {
      id,
      version: (await r.call('manufacturing.getProduction', { id })).version,
    })
  const as = async (login: string) => {
    await r.app.client.logout()
    await r.app.client.login({ login, password })
  }
  const owner = async () => {
    await r.app.client.logout()
    await r.app.client.login({ login: 'owner', password: 'test-password' })
  }
  const attempt = async (fn: string, input: Row) => (await r.app.client.call<Row>(fn, input)).value
  const codes = (result: Row) => ((result.errors as Row[] | undefined) ?? []).map((error) => error.code)
  const consumed = async (id: string) =>
    Object.fromEntries(
      ((await r.fixture('manufacturing.getConsumption', { id })).components as Row[]).map((line) => [
        String(line.productId).replace(':default', ''),
        String(line.consumed),
      ]),
    )
  const page = async (path: string) => {
    const response = await r.app.client.get(`${path}${path.includes('?') ? '&' : '?'}lang=vi`)
    return { status: response.status, body: await response.text() }
  }
  const post = (id: string, fields: Record<string, string>) =>
    r.app.client.post(
      `/admin/manufacturing/orders/${encodeURIComponent(id)}?lang=vi`,
      new URLSearchParams({ action: 'consume', ...fields }),
      { headers: { 'content-type': 'application/x-www-form-urlencoded' }, redirect: 'manual' },
    )
  return { ...r, as, owner, attempt, codes, consumed, page, post }
}

const forbidden = (error: unknown) => (error as { status?: number }).status === 403

test('manufacturing actual materials HTTP: under a blocking BOM the floor adds a material and drops an unused line, and Block judges only the lines the BOM gave (Q22)', async (t) => {
  const r = await shop(t)
  const before = await r.call('manufacturing.getBom', { id: 'jam' })
  const read = await r.call('manufacturing.getConsumption', { id: 'jam-mo' })
  assert.deepEqual([read.policy, read.fixed, read.prefill], ['strict', true, false])
  // The page offers a new line and drops unused ones; a line the BOM gave keeps its product.
  const { body } = await r.page('/admin/manufacturing/orders/jam-mo')
  assert.match(body, /thêm nguyên liệu khác hoặc xoá dòng chưa dùng/)
  assert.match(body, /keptField(?:&quot;|"):(?:&quot;|")used/)
  assert.match(body, /newRow(?:&quot;|"):/)
  // The grid's configuration is serialized with sorted keys.
  assert.match(
    body,
    /(?:&quot;|")id(?:&quot;|"):(?:&quot;|")kiwi:default(?:&quot;|"),[^}]*productLocked(?:&quot;|"):true[^}]*used(?:&quot;|"):false/,
  )
  // Apples beyond what the BOM asks are still blocked.
  assert.deepEqual(
    r.codes(
      await r.attempt('manufacturing.consumeProduction', {
        id: 'jam-mo',
        components: [{ productId: 'apple:default', consumed: '3' }],
      }),
    ),
    ['manufacturing.error.consumeStrict'],
  )
  assert.deepEqual(await r.consumed('jam-mo'), { apple: '0', kiwi: '0' }, 'a refusal records nothing')
  // Kiwi dropped while unused and pear added from the page: pear needs nothing, so Block lets 5 through.
  const saved = await r.post('jam-mo', {
    components: JSON.stringify({
      added: [{ id: 'new-1', index: 2, values: { productId: 'pear:default', consumed: 5 } }],
      updated: [{ id: 'apple:default', values: { consumed: 2 } }],
      removed: ['kiwi:default'],
      order: null,
    }),
  })
  assert.equal(saved.status, 303, await saved.text())
  assert.deepEqual(await r.consumed('jam-mo'), { apple: '2', pear: '5' })
  // A line used is kept.
  assert.deepEqual(
    r.codes(
      await r.attempt('manufacturing.consumeProduction', {
        id: 'jam-mo',
        removed: ['apple:default'],
        components: [],
      }),
    ),
    ['manufacturing.error.componentUsed'],
  )
  assert.deepEqual(await r.call('manufacturing.getBom', { id: 'jam' }), before, 'the BOM never changes')
})

test('manufacturing actual materials HTTP: a flexible order starts from the BOM, records a line left alone as shown, and leaves the BOM as it was (Q18)', async (t) => {
  const r = await shop(t)
  const before = await r.call('manufacturing.getBom', { id: 'gq01' })
  const read = await r.call('manufacturing.getConsumption', { id: 'sale:l-so-tam' })
  assert.deepEqual([read.policy, read.fixed, read.prefill], ['flexible', false, true])
  const first = await r.page('/admin/manufacturing/orders/sale%3Al-so-tam')
  assert.match(first.body, /Các dòng điền sẵn theo định mức/)
  // Apples need 2, shown as used 2 while nothing is recorded yet.
  assert.match(
    first.body,
    /consumed(?:&quot;|"):2,(?:&quot;|")id(?:&quot;|"):(?:&quot;|")apple:default(?:&quot;|"),(?:&quot;|")need(?:&quot;|"):2,[^}]*recorded(?:&quot;|"):0/,
  )
  // Apples corrected to 3, kiwi swapped for pear: kiwi goes, pear is recorded, apples as typed.
  const saved = await r.post('sale:l-so-tam', {
    components: JSON.stringify({
      added: [],
      updated: [
        { id: 'apple:default', values: { consumed: 3 } },
        { id: 'kiwi:default', values: { productId: 'pear:default', consumed: 1 } },
      ],
      removed: [],
      order: null,
    }),
  })
  assert.equal(saved.status, 303, await saved.text())
  assert.deepEqual(await r.consumed('sale:l-so-tam'), { apple: '3', pear: '1' })
  // Another order, left as filled in: every line is recorded at what the BOM asks.
  const untouched = await r.post('sale:l-so-lan', {
    components: JSON.stringify({ added: [], updated: [], removed: [], order: null }),
  })
  assert.equal(untouched.status, 303, await untouched.text())
  assert.deepEqual(await r.consumed('sale:l-so-lan'), { apple: '2', kiwi: '1' })
  // The grid posts only what changed: a product swapped without a new figure, and a line whose
  // note alone changed, are still recorded at the figure they show.
  const sparse = await r.post('sale:l-so-none', {
    components: JSON.stringify({
      added: [],
      updated: [
        { id: 'apple:default', values: { note: 'bruised' } },
        { id: 'kiwi:default', values: { productId: 'pear:default' } },
      ],
      removed: [],
      order: null,
    }),
  })
  assert.equal(sparse.status, 303, await sparse.text())
  assert.deepEqual(await r.consumed('sale:l-so-none'), { apple: '2', pear: '1' })
  // Once recorded, the page shows what was recorded, and the figures only grow.
  const after = await r.call('manufacturing.getConsumption', { id: 'sale:l-so-tam' })
  assert.equal(after.prefill, false)
  const again = await r.page('/admin/manufacturing/orders/sale%3Al-so-tam')
  assert.doesNotMatch(again.body, /Các dòng điền sẵn theo định mức/)
  assert.deepEqual(await r.call('manufacturing.getBom', { id: 'gq01' }), before, 'the BOM never changes')
})

test('manufacturing actual materials HTTP: sales reads the orders, records only on its own sales, and is refused everything else (Q20)', async (t) => {
  const r = await shop(t)
  await r.as('lan')
  // The list opens, with no planning action; the orders' pages open.
  const list = await r.page('/admin/manufacturing')
  assert.equal(list.status, 200)
  assert.match(list.body, /HCM\/SX\/0201/)
  assert.doesNotMatch(list.body, /\/admin\/manufacturing\/new/)
  for (const id of ['sale%3Al-so-lan', 'sale%3Al-so-tam', 'jam-mo'])
    assert.equal((await r.page(`/admin/manufacturing/orders/${id}`)).status, 200)
  // Her own sale's order offers the use form; another's does not.
  // The use form, by its id: the page's guide names the action too.
  assert.match(
    (await r.page('/admin/manufacturing/orders/sale%3Al-so-lan')).body,
    /id="manufacturing-order-consume"/,
  )
  assert.doesNotMatch(
    (await r.page('/admin/manufacturing/orders/sale%3Al-so-tam')).body,
    /id="manufacturing-order-consume"/,
  )
  const record = (id: string) =>
    r.attempt('manufacturing.consumeProduction', {
      id,
      components: [{ productId: 'apple:default', consumed: '1' }],
      reportedBy: 'owner',
    })
  assert.equal((await record('sale:l-so-lan')).ok, true)
  // Refused on the server: another's sale, a sale with no salesperson, an order from no sale.
  assert.deepEqual(r.codes(await record('sale:l-so-tam')), ['manufacturing.error.recordNotYourSale'])
  assert.deepEqual(r.codes(await record('sale:l-so-none')), ['manufacturing.error.recordNoSeller'])
  assert.deepEqual(r.codes(await record('jam-mo')), ['manufacturing.error.recordNoSale'])
  // Posted from the page anyway, another's sale is refused in words and records nothing.
  const posted = await r.post('sale:l-so-tam', {
    components: JSON.stringify({
      added: [],
      updated: [{ id: 'apple:default', values: { consumed: 1 } }],
      removed: [],
      order: null,
    }),
    reportedBy: 'owner',
  })
  assert.equal(posted.status, 200)
  assert.match(await posted.text(), /bạn chỉ ghi tiêu hao cho đơn mình bán/)
  assert.deepEqual(await r.consumed('sale:l-so-tam'), { apple: '0', kiwi: '0' })
  // BOMs, operations, costs and lot tracing stay closed, as functions and as screens.
  for (const [fn, input] of [
    ['manufacturing.getBom', { id: 'gq01' }],
    ['manufacturing.listBoms', {}],
    ['manufacturing.listWorkOrders', {}],
    ['manufacturing.getProductionCost', { id: 'sale:l-so-lan' }],
    ['manufacturing.traceLot', { lotId: 'any' }],
    [
      'manufacturing.saveProduction',
      {
        id: 'x',
        name: 'X',
        productId: 'jam:default',
        productQty: '1',
        productUomId: 'each',
        sourceLocationId: 'hcm:stock',
        productionLocationId: 'production',
        destinationLocationId: 'hcm:stock',
        scheduledStart: '2026-12-02T01:00:00.000Z',
      },
    ],
    ['manufacturing.completeProduction', { id: 'sale:l-so-lan', version: 1 }],
  ] as const)
    await assert.rejects(() => r.app.client.call(fn, input), forbidden, fn)
  for (const path of ['/admin/manufacturing/boms', '/admin/manufacturing/work', '/admin/manufacturing/new'])
    assert.equal((await r.page(path)).status, 403, path)

  // The sales lead records on every order of a sale with a salesperson, and on no other.
  await r.as('minh')
  assert.equal((await record('sale:l-so-tam')).ok, true)
  assert.deepEqual(r.codes(await record('sale:l-so-none')), ['manufacturing.error.recordNoSeller'])
  assert.deepEqual(r.codes(await record('jam-mo')), ['manufacturing.error.recordNoSale'])
  await assert.rejects(() => r.app.client.call('manufacturing.getBom', { id: 'gq01' }), forbidden)
  await r.owner()
  assert.deepEqual(await r.consumed('sale:l-so-none'), { apple: '0', kiwi: '0' })
})
