import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defineFn, defineModule } from '@ketvietlab/ketjs'
import type { Row } from '@ketvietlab/ketjs'
import { functions as stockFunctions } from '../packages/ketsuite/src/modules/stock/functions.ts'
import { stockFunctionSpecs } from '../packages/ketsuite/src/modules/stock/index.ts'
import { completeIssueBelowZero } from '../packages/ketsuite/src/modules/stock/functions/pickings.ts'
import { boot } from './fixtures/sale/commerce.ts'

/**
 * M11, stock below zero (owner 10-11-2026): the floor uses what the basket needs even when stock says
 * there is not enough of it. A production order's component issue takes a product not tracked by lot
 * below zero and flags the line short; a lot-tracked product is refused as before, and deliveries and
 * transfers keep the stock rules they had.
 */

// PostgreSQL numbers its placeholders; SQLite takes `?`.
const sql = (text: string) => {
  let n = 0
  return process.env.KET_COMMERCE_PG ? text.replace(/\?/g, () => `$${++n}`) : text
}

// Stock's own below-zero issue, called the way Manufacturing calls it, under completePicking's effects.
const probe = defineModule({
  name: 'stock_below_zero_probe',
  depends: ['stock'],
  optional: ['account'],
  functions: {
    issue: defineFn({
      input: { id: 'id' },
      effects: stockFunctionSpecs.completePicking!.effects,
      handler: async (ctx, args) => {
        const result = await completeIssueBelowZero(ctx, args.id)
        return { ok: result.ok, taken: result.taken }
      },
    }),
    // Calls the public handler as other modules do, with below-zero options it must not take.
    complete: defineFn({
      input: { id: 'id' },
      effects: stockFunctionSpecs.completePicking!.effects,
      handler: async (ctx, args) => {
        const handler = stockFunctionSpecs.completePicking!.handler as (...input: unknown[]) => Promise<Row>
        const taken: unknown[] = []
        const result = await handler(ctx, { id: args.id, createBackorder: false }, { belowZero: true, taken })
        return { ok: result.ok, taken }
      },
    }),
  },
})

const probed = {
  modules: [probe],
  permissions: {
    stock_below_zero_probe: {
      posture: 'internal/headless' as const,
      owner: 'stock_below_zero_probe',
      bundles: {},
      functions: {},
      exemptions: {
        'stock_below_zero_probe.issue': {
          reason: 'internal-route' as const,
          authority: 'test probe of stock.completeIssueBelowZero',
        },
        'stock_below_zero_probe.complete': {
          reason: 'internal-route' as const,
          authority: 'test probe of the stock.completePicking handler',
        },
      },
    },
  },
}

const shop = async (t: Parameters<typeof boot>[0], options: Parameters<typeof boot>[1] = {}) => {
  const r = await boot(t, options)
  await r.save('stock.saveWarehouse', { id: 'hcm', name: 'HCM', code: 'HCM' })
  await r.save('stock.saveLocation', { id: 'production', name: 'Sản xuất', usage: 'production' })
  await r.save('stock.saveLocation', { id: 'count', name: 'Kiểm kê', usage: 'inventory' })
  await r.save('partner.savePartner', { id: 'buyer', kind: 'company', name: 'Buyer' })
  await r.save('partner.grantRole', { id: 'buyer-role', partnerId: 'buyer', role: 'customer' })
  for (const [id, name, tracking, stock] of [
    ['apple', 'Táo', 'none', '3'],
    ['pear', 'Lê', 'none', '2'],
    ['honey', 'Mật ong', 'lot', '1'],
    ['basket', 'Giỏ quà', 'none', null],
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
    await r.save('stock.configureProduct', { templateId: id, isStorable: true, tracking })
    await r.save('product.setCost', { productId: `${id}:default`, standardPrice: '10' })
    if (tracking === 'lot')
      await r.save('stock.createLot', { id: `${id}-lot`, productId: `${id}:default`, name: 'MO-01' })
    if (stock)
      await r.save('stock.adjustInventory', {
        id: `seed-${id}`,
        productId: `${id}:default`,
        locationId: 'hcm:stock',
        inventoryLocationId: 'count',
        countedQuantity: stock,
        productUomId: 'each',
        ...(tracking === 'lot' ? { lotId: `${id}-lot` } : {}),
      })
  }
  const attempt = async (fn: string, input: Row) => (await r.app.client.call<Row>(fn, input)).value
  const lines = async (id: string) =>
    Object.fromEntries(
      ((await r.call('manufacturing.getConsumption', { id })).components as Row[]).map((line) => [
        String(line.productId).replace(':default', ''),
        [line.consumed, line.short],
      ]),
    )
  // What every owned location holds of a product, and what the books value it at.
  const held = async (product: string) => {
    const rows = await r.app.adapter!.all(
      sql(
        `SELECT q.quantity FROM stock_quant q JOIN stock_location l ON l.id = q."locationId"
         WHERE q."productId" = ? AND l.usage = 'internal'`,
      ),
      [`${product}:default`],
    )
    return rows.reduce((sum, row) => sum + Number(row.quantity), 0)
  }
  const valued = async (product: string) => {
    const [row] = await r.app.adapter!.all(
      sql(`SELECT quantity, value FROM stock_product_valuation WHERE "productId" = ?`),
      [`${product}:default`],
    )
    return [Number(row?.quantity ?? 0), Number(row?.value ?? 0)]
  }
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
  const transfer = async (
    id: string,
    type: 'incoming' | 'outgoing' | 'internal',
    product: string,
    quantity: string,
    scheduledDate?: string,
  ) => {
    await r.save('stock.createPicking', {
      id,
      name: id,
      pickingTypeId: `hcm:${type}`,
      ...(scheduledDate ? { scheduledDate } : {}),
    })
    await r.save('stock.addMove', {
      id: `${id}-move`,
      pickingId: id,
      name: product,
      productId: `${product}:default`,
      productUomId: 'each',
      productUomQty: quantity,
    })
    await r.save('stock.confirmPicking', { id })
    if (type === 'incoming')
      await r.save('stock.saveMoveLine', { id: `${id}-line`, moveId: `${id}-move`, quantity })
    else await r.save('stock.assignPicking', { id })
  }
  return { ...r, attempt, lines, held, valued, order, transfer }
}

test('manufacturing below zero HTTP: use past the stock of a product not tracked by lot goes below zero and flags the line, the order and the list', async (t) => {
  const r = await shop(t)
  await r.save('manufacturing.saveProduction', r.order('0001', { productId: 'basket:default', bomId: null }))
  await r.save('manufacturing.confirmProduction', { id: '0001', version: 1 })
  // 3 apples in stock, 5 used: the source goes to −2 and the line keeps the 2 it lacked.
  const used = await r.attempt('manufacturing.consumeProduction', {
    id: '0001',
    components: [
      { productId: 'apple:default', consumed: '5' },
      { productId: 'pear:default', consumed: '1' },
    ],
  })
  assert.equal(used.ok, true, JSON.stringify(used))
  assert.deepEqual(await r.lines('0001'), { apple: ['5', '2'], pear: ['1', '0'] })
  assert.equal(await r.held('apple'), -2)
  assert.deepEqual(
    (
      await r.app.adapter!.all(
        sql(`SELECT quantity FROM stock_quant WHERE "productId" = ? AND "locationId" = ?`),
        ['apple:default', 'hcm:stock'],
      )
    ).map((row) => Number(row.quantity)),
    [-2],
  )
  // More of it later adds to what it lacked.
  assert.equal(
    (
      await r.attempt('manufacturing.consumeProduction', {
        id: '0001',
        components: [{ productId: 'apple:default', consumed: '6' }],
      })
    ).ok,
    true,
  )
  assert.deepEqual((await r.lines('0001')).apple, ['6', '3'])
  assert.equal(await r.held('apple'), -3)

  // The order reads as short in the queue and the list, and its page says so on the line.
  const [queued] = ((await r.call('manufacturing.productionQueue', {})) as unknown as Row[]).filter(
    (row) => row.id === '0001',
  )
  assert.deepEqual([queued!.material, queued!.shortUsed], ['short', true])
  const page = await (await r.app.client.get('/admin/manufacturing/orders/0001?lang=vi')).text()
  assert.match(page, /Đã dùng quá tồn kho/)
  assert.match(page, /Táo: thiếu 3/)
  assert.match(page, /Thiếu tồn/)
  const english = await (await r.app.client.get('/admin/manufacturing/orders/0001?lang=en')).text()
  assert.match(english, /Used more than is in stock/)
  const list = await (await r.app.client.get('/admin/manufacturing?lang=vi&material=short')).text()
  assert.match(list, /HCM\/SX\/0001/)
  assert.match(list, /Thiếu nguyên liệu/)

  // The order closes, its basket comes in and goes out on its sale.
  const current = await r.call('manufacturing.getProduction', { id: '0001' })
  assert.equal(
    (await r.attempt('manufacturing.completeProduction', { id: '0001', version: current.version })).ok,
    true,
  )
  assert.equal((await r.call('manufacturing.getProduction', { id: '0001' })).state, 'done')
  assert.equal(await r.held('basket'), 1)
  await r.save('sale.createOrder', { id: 'so-1', partnerId: 'buyer', warehouseId: 'hcm' })
  await r.save('sale.addLine', {
    id: 'so-1-basket',
    orderId: 'so-1',
    productId: 'basket:default',
    productUomId: 'each',
    productUomQty: '1',
    priceUnit: '100',
  })
  await r.save('sale.confirmOrder', { id: 'so-1' })
  await r.save('stock.confirmPicking', { id: 'so-1:delivery' })
  await r.save('stock.assignPicking', { id: 'so-1:delivery' })
  assert.equal((await r.attempt('stock.validatePicking', { id: 'so-1:delivery' })).ok, true)
  assert.equal((await r.call('stock.getPicking', { id: 'so-1:delivery' })).state, 'done')
  assert.equal(await r.held('basket'), 0)
})

test('manufacturing below zero HTTP: a lot-tracked component short of stock is refused as before, and nothing moves', async (t) => {
  const r = await shop(t)
  await r.save('manufacturing.saveProduction', r.order('0002', { productId: 'basket:default', bomId: null }))
  await r.save('manufacturing.confirmProduction', { id: '0002', version: 1 })
  const refused = await r.attempt('manufacturing.consumeProduction', {
    id: '0002',
    components: [
      { productId: 'honey:default', consumed: '3' },
      { productId: 'apple:default', consumed: '5' },
    ],
  })
  assert.equal(refused.ok, false)
  assert.deepEqual(
    (refused.errors as Row[]).map((error) => [error.code, (error.params as Row).available]),
    [['manufacturing.error.consumeShort', '1']],
  )
  assert.deepEqual([await r.held('honey'), await r.held('apple')], [1, 3])
  assert.deepEqual(await r.lines('0002'), {})
})

test('manufacturing below zero HTTP: deliveries and transfers short of stock still move only what is there', async (t) => {
  const r = await shop(t)
  // 2 pears: a delivery of 5 sends 2 and leaves 3 to a backorder; nothing goes below zero.
  await r.transfer('out-1', 'outgoing', 'pear', '5')
  assert.equal((await r.attempt('stock.validatePicking', { id: 'out-1', backorder: 'create' })).ok, true)
  assert.equal(await r.held('pear'), 0)
  const delivered = await r.call('stock.getPicking', { id: 'out-1' })
  assert.equal((delivered.moves as Row[])[0]!.quantity, '2')
  // A transfer between owned locations of more apples than there are moves what there is.
  await r.transfer('int-1', 'internal', 'apple', '5')
  await r.save('stock.completePicking', { id: 'int-1', createBackorder: false })
  const moved = await r.call('stock.getPicking', { id: 'int-1' })
  assert.equal((moved.moves as Row[])[0]!.quantity, '3')
  const quants = await r.app.adapter!.all(
    sql(
      `SELECT q.quantity FROM stock_quant q JOIN stock_location l ON l.id = q."locationId"
       WHERE q."productId" = ? AND l.usage = 'internal'`,
    ),
    ['apple:default'],
  )
  assert.deepEqual(
    quants.map((row) => Number(row.quantity)).filter((quantity) => quantity < 0),
    [],
    'no owned location of apples is below zero',
  )
  assert.equal(await r.held('apple'), 3)
})

test('manufacturing below zero HTTP: the public complete handler moves only what is there, whatever extra options a caller passes it (T-19)', async (t) => {
  const r = await shop(t, { probe: probed })
  // 3 apples, a transfer of 5: asked to go below zero through the handler, it still moves 3.
  await r.transfer('int-1', 'internal', 'apple', '5')
  const completed = (
    await r.app.fixture.call<Row>(
      'stock_below_zero_probe.complete',
      { id: 'int-1' },
      { scope: { company: 'acme', branches: null } },
    )
  ).value as Row
  assert.equal(completed.ok, true, JSON.stringify(completed))
  assert.deepEqual(completed.taken, [])
  const moved = await r.call('stock.getPicking', { id: 'int-1' })
  assert.equal((moved.moves as Row[])[0]!.quantity, '3')
  assert.equal(await r.held('apple'), 3)
})

test('manufacturing below zero HTTP: a receipt that covers what was used below zero leaves stock and its value agreeing', async (t) => {
  const r = await shop(t)
  await r.save('manufacturing.saveProduction', r.order('0003', { productId: 'basket:default', bomId: null }))
  await r.save('manufacturing.confirmProduction', { id: '0003', version: 1 })
  await r.save('manufacturing.consumeProduction', {
    id: '0003',
    components: [{ productId: 'apple:default', consumed: '5' }],
  })
  // 3 at 10 went out, then 2 more at the catalogue cost: −2 apples worth −20.
  assert.deepEqual(await r.valued('apple'), [-2, -20])
  assert.equal(await r.held('apple'), -2)
  await r.transfer('in-1', 'incoming', 'apple', '10')
  await r.save('stock.completePicking', { id: 'in-1', createBackorder: false })
  assert.equal(await r.held('apple'), 8)
  const [quantity, value] = await r.valued('apple')
  assert.deepEqual([quantity, value], [8, 80], 'the books hold what the shelves hold, at 10 each')
  const layers = await r.app.adapter!.all(
    sql(`SELECT quantity, value FROM stock_valuation_layer WHERE "productId" = ?`),
    ['apple:default'],
  )
  assert.deepEqual(
    [
      layers.reduce((sum, row) => sum + Number(row.quantity), 0),
      layers.reduce((sum, row) => sum + Number(row.value), 0),
    ],
    [quantity, value],
    'the layers add up to the same',
  )
})

test('manufacturing below zero HTTP: stock itself never takes a lot-tracked product below zero, whoever asks', async (t) => {
  const r = await shop(t, { probe: probed })
  // One issue of 3 honey (1 on its lot) and 5 apples (3 in stock), reserved as far as stock goes.
  await r.save('stock.createPicking', { id: 'issue-1', name: 'issue-1', pickingTypeId: 'hcm:outgoing' })
  for (const [product, quantity] of [
    ['honey', '3'],
    ['apple', '5'],
  ] as const)
    await r.save('stock.addMove', {
      id: `issue-1-${product}`,
      pickingId: 'issue-1',
      name: product,
      productId: `${product}:default`,
      productUomId: 'each',
      productUomQty: quantity,
    })
  await r.save('stock.confirmPicking', { id: 'issue-1' })
  await r.save('stock.assignPicking', { id: 'issue-1' })
  const issued = (
    await r.app.fixture.call<Row>(
      'stock_below_zero_probe.issue',
      { id: 'issue-1' },
      { scope: { company: 'acme', branches: null } },
    )
  ).value as Row
  assert.equal(issued.ok, true, JSON.stringify(issued))
  // The apples, not tracked by lot, take the 2 they lack below zero; the honey sends its one lot and
  // takes nothing it does not hold.
  assert.deepEqual(
    (issued.taken as Row[]).map((row) => [row.productId, row.quantity]),
    [['apple:default', '2']],
  )
  assert.deepEqual([await r.held('honey'), await r.held('apple')], [0, -2])
})

/** A basket of two apples, with `stock` apples on hand. */
const basketShop = async (
  t: Parameters<typeof boot>[0],
  stock: string,
  options: Parameters<typeof boot>[1] = {},
) => {
  const r = await shop(t, options)
  await r.save('stock.adjustInventory', {
    id: `seed-apple-${stock}`,
    productId: 'apple:default',
    locationId: 'hcm:stock',
    inventoryLocationId: 'count',
    countedQuantity: stock,
    productUomId: 'each',
  })
  await r.save('manufacturing.saveBom', {
    id: 'gq01',
    code: 'GQ-01',
    productId: 'basket:default',
    productQty: '1',
    productUomId: 'each',
    lines: [{ id: 'gq01-apple', productId: 'apple:default', productQty: '2', productUomId: 'each' }],
  })
  const confirmed = async (id: string) => {
    await r.save('manufacturing.saveProduction', r.order(id, { productId: 'basket:default', bomId: 'gq01' }))
    await r.save('manufacturing.confirmProduction', { id, version: 1 })
  }
  // What a transfer's apple move holds, and the state it and the transfer are in.
  const holds = async (pickingId: string) => {
    const [move] = await r.app.adapter!.all(
      sql(`SELECT state, quantity FROM stock_move WHERE "pickingId" = ? AND "productId" = 'apple:default'`),
      [pickingId],
    )
    const [picking] = await r.app.adapter!.all(sql('SELECT state FROM stock_picking WHERE id = ?'), [
      pickingId,
    ])
    return [String(move?.state), Number(move?.quantity), String(picking?.state)]
  }
  const raw = async (id: string) =>
    String(
      (
        await r.app.adapter!.all(sql('SELECT "rawPickingId" FROM manufacturing_production WHERE id = ?'), [
          id,
        ])
      )[0]?.rawPickingId,
    )
  // The apples on the shelf never hold more than the shelf has.
  const withinStock = async () => {
    const [quant] = await r.app.adapter!.all(
      sql(`SELECT quantity, "reservedQuantity" FROM stock_quant WHERE "productId" = ? AND "locationId" = ?`),
      ['apple:default', 'hcm:stock'],
    )
    assert.ok(
      Number(quant?.reservedQuantity) <= Math.max(0, Number(quant?.quantity)) + 1e-9,
      `reserved within stock: ${JSON.stringify(quant)}`,
    )
    return [Number(quant?.quantity), Number(quant?.reservedQuantity)]
  }
  return { ...r, confirmed, holds, raw, withinStock }
}

test('manufacturing below zero HTTP: use past the stock while another order holds the same component goes below zero, and that order waits for apples (T-11)', async (t) => {
  // 5 apples; one sale of two baskets made two orders, each holding 2.
  const r = await basketShop(t, '5')
  await r.confirmed('l-1')
  await r.confirmed('l-2')
  assert.deepEqual(await r.holds(await r.raw('l-2')), ['assigned', 2, 'assigned'])
  // The first basket took 6 apples: the order records it, and the stock goes to −1.
  const used = await r.attempt('manufacturing.consumeProduction', {
    id: 'l-1',
    components: [{ productId: 'apple:default', consumed: '6' }],
  })
  assert.equal(used.ok, true, JSON.stringify(used))
  assert.equal(await r.held('apple'), -1)
  assert.equal((await r.lines('l-1')).apple?.[0], '6')
  assert.ok(Number((await r.lines('l-1')).apple?.[1]) > 0, 'the line is flagged short')
  // Below zero, the other order holds nothing and waits for apples, not paused.
  assert.deepEqual(await r.withinStock(), [-1, 0])
  assert.deepEqual(await r.holds(await r.raw('l-2')), ['confirmed', 0, 'confirmed'])
  const [paused] = await r.app.adapter!.all(
    sql('SELECT "reservationPaused" FROM stock_picking WHERE id = ?'),
    [await r.raw('l-2')],
  )
  assert.ok(!paused?.reservationPaused, 'given back, not paused')
  // It still records its use, further below zero and flagged, and closes.
  const second = await r.attempt('manufacturing.consumeProduction', {
    id: 'l-2',
    components: [{ productId: 'apple:default', consumed: '2' }],
  })
  assert.equal(second.ok, true, JSON.stringify(second))
  assert.equal(await r.held('apple'), -3)
  assert.equal((await r.lines('l-2')).apple?.[1], '2')
  const current = await r.call('manufacturing.getProduction', { id: 'l-2' })
  assert.equal(
    (await r.attempt('manufacturing.completeProduction', { id: 'l-2', version: current.version })).ok,
    true,
  )
  assert.equal((await r.call('manufacturing.getProduction', { id: 'l-2' })).state, 'done')
})

test('manufacturing below zero HTTP: use past the stock while a sale delivery holds the same component takes it back, and the delivery ships once apples come in (T-11)', async (t) => {
  // 5 apples: an order holds 2 and a delivery to a customer holds 2.
  const r = await basketShop(t, '5')
  await r.confirmed('l-1')
  await r.transfer('ship-1', 'outgoing', 'apple', '2')
  assert.deepEqual(await r.holds('ship-1'), ['assigned', 2, 'assigned'])
  const used = await r.attempt('manufacturing.consumeProduction', {
    id: 'l-1',
    components: [{ productId: 'apple:default', consumed: '6' }],
  })
  assert.equal(used.ok, true, JSON.stringify(used))
  assert.equal(await r.held('apple'), -1)
  assert.deepEqual(await r.withinStock(), [-1, 0])
  // The delivery is no longer ready: it waits for apples, and is not shipped below zero.
  assert.deepEqual(await r.holds('ship-1'), ['confirmed', 0, 'confirmed'])
  assert.equal((await r.attempt('stock.validatePicking', { id: 'ship-1' })).ok, false)
  assert.equal(await r.held('apple'), -1)
  // 5 apples come in: reserved again, as any transfer waiting for goods is, the delivery ships.
  await r.transfer('in-1', 'incoming', 'apple', '5')
  assert.equal((await r.attempt('stock.validatePicking', { id: 'in-1' })).ok, true)
  await r.save('stock.assignPicking', { id: 'ship-1' })
  assert.deepEqual(await r.holds('ship-1'), ['assigned', 2, 'assigned'])
  assert.equal((await r.attempt('stock.validatePicking', { id: 'ship-1' })).ok, true)
  assert.equal(await r.held('apple'), 2)
  await r.withinStock()
})

test('manufacturing below zero HTTP: below zero, other orders give back before a delivery, the latest first, and only as much as the shelf lacks (T-11)', async (t) => {
  // 10 apples: three orders hold 2 each and a delivery holds 2, so 2 are free.
  const r = await basketShop(t, '10')
  for (const id of ['l-1', 'l-2', 'l-3']) await r.confirmed(id)
  await r.transfer('ship-1', 'outgoing', 'apple', '2')
  // 7 apples on the first basket: 4 are there, 3 are not, so the shelf keeps 3 and may hold 3.
  const used = await r.attempt('manufacturing.consumeProduction', {
    id: 'l-1',
    components: [{ productId: 'apple:default', consumed: '7' }],
  })
  assert.equal(used.ok, true, JSON.stringify(used))
  assert.deepEqual(await r.withinStock(), [3, 3])
  // The order confirmed last gives back all it held, the one before it part, the delivery nothing.
  assert.deepEqual(await r.holds(await r.raw('l-3')), ['confirmed', 0, 'confirmed'])
  assert.deepEqual(await r.holds(await r.raw('l-2')), ['partially_available', 1, 'confirmed'])
  assert.deepEqual(await r.holds('ship-1'), ['assigned', 2, 'assigned'])
})

test('manufacturing below zero HTTP: apples given back after use below zero go back on the shelf, and the order that gave way holds them again (T-11)', async (t) => {
  const r = await basketShop(t, '5')
  await r.confirmed('l-1')
  await r.confirmed('l-2')
  const used = await r.attempt('manufacturing.consumeProduction', {
    id: 'l-1',
    components: [{ productId: 'apple:default', consumed: '6' }],
  })
  assert.equal(used.ok, true, JSON.stringify(used))
  assert.deepEqual(await r.withinStock(), [-1, 0])
  // Two apples were not used after all: the shelf comes back to 1.
  const back = await r.attempt('manufacturing.returnComponents', {
    id: 'l-1',
    components: [{ productId: 'apple:default', quantity: '2' }],
  })
  assert.equal(back.ok, true, JSON.stringify(back))
  assert.equal(await r.held('apple'), 1)
  // What the order used is what it took less what it gave back.
  assert.equal((await r.lines('l-1')).apple?.[0], '4')
  await r.withinStock()
  // The order that gave way holds what is there again.
  await r.save('stock.assignPicking', { id: await r.raw('l-2') })
  assert.deepEqual(await r.holds(await r.raw('l-2')), ['partially_available', 1, 'confirmed'])
  assert.deepEqual(await r.withinStock(), [1, 1])
})

test('manufacturing below zero HTTP: an internal transfer holding the same component gives back after other orders, and only what the shelf lacks (T-11)', async (t) => {
  // 7 apples: two orders hold 2 each, a transfer to another shelf holds 2, so 1 is free.
  const r = await basketShop(t, '7')
  await r.confirmed('l-1')
  await r.confirmed('l-2')
  await r.transfer('move-1', 'internal', 'apple', '2')
  assert.deepEqual(await r.holds('move-1'), ['assigned', 2, 'assigned'])
  // 6 apples on the first basket: 3 are there, 3 are not, so the shelf keeps 1 and may hold 1.
  const used = await r.attempt('manufacturing.consumeProduction', {
    id: 'l-1',
    components: [{ productId: 'apple:default', consumed: '6' }],
  })
  assert.equal(used.ok, true, JSON.stringify(used))
  assert.deepEqual(await r.withinStock(), [1, 1])
  // The other order gives back first and all it held; the transfer keeps what the shelf still has,
  // and, shipping what is there, stays ready with it.
  assert.deepEqual(await r.holds(await r.raw('l-2')), ['confirmed', 0, 'confirmed'])
  assert.deepEqual(await r.holds('move-1'), ['partially_available', 1, 'assigned'])
})

test('manufacturing below zero HTTP: an order, a delivery and a transfer that gave way hold again on their own once apples come in (T-11, T-14)', async (t) => {
  // 9 apples: two orders, a delivery and a transfer hold 2 each, so 1 is free.
  const r = await basketShop(t, '9', { worker: true })
  // A warehouse that reserves on confirmation; one left to reserve by hand never runs on its own (K60).
  await r.save('stock.saveWarehouse', {
    id: 'hcm',
    name: 'HCM',
    code: 'HCM',
    reservationMethod: 'at_confirm',
  })
  await r.confirmed('l-1')
  await r.confirmed('l-2')
  await r.transfer('ship-1', 'outgoing', 'apple', '2')
  await r.transfer('move-1', 'internal', 'apple', '2')
  await r.app.drainJobs()
  // 9 apples on the first basket: 3 are there, 6 are not, so the shelf is empty and holds nothing.
  const used = await r.attempt('manufacturing.consumeProduction', {
    id: 'l-1',
    components: [{ productId: 'apple:default', consumed: '9' }],
  })
  assert.equal(used.ok, true, JSON.stringify(used))
  assert.deepEqual(await r.withinStock(), [0, 0])
  for (const id of [await r.raw('l-2'), 'ship-1', 'move-1'])
    assert.deepEqual(await r.holds(id), ['confirmed', 0, 'confirmed'], id)
  // 6 apples come in: the run that offers freed goods reserves each of them again.
  await r.transfer('in-1', 'incoming', 'apple', '6')
  assert.equal((await r.attempt('stock.validatePicking', { id: 'in-1' })).ok, true)
  await r.app.drainJobs()
  // The order's component issue follows the warehouse it takes from, as the delivery and transfer do.
  for (const id of [await r.raw('l-2'), 'ship-1', 'move-1'])
    assert.deepEqual(await r.holds(id), ['assigned', 2, 'assigned'], id)
  assert.deepEqual(await r.withinStock(), [6, 6])
})

test('manufacturing below zero HTTP: in a warehouse that reserves by hand, an order short of apples still waits for a person once they come in (K60, T-14)', async (t) => {
  // HCM never chose a method, so it reserves by hand: 1 apple, an order needing 2 holds it.
  const r = await basketShop(t, '1', { worker: true })
  await r.confirmed('l-1')
  assert.deepEqual(await r.holds(await r.raw('l-1')), ['partially_available', 1, 'confirmed'])
  await r.transfer('in-1', 'incoming', 'apple', '5')
  assert.equal((await r.attempt('stock.validatePicking', { id: 'in-1' })).ok, true)
  await r.app.drainJobs()
  assert.deepEqual(await r.holds(await r.raw('l-1')), ['partially_available', 1, 'confirmed'])
  assert.deepEqual(await r.withinStock(), [6, 1])
  await r.save('stock.assignPicking', { id: await r.raw('l-1') })
  assert.deepEqual(await r.holds(await r.raw('l-1')), ['assigned', 2, 'assigned'])
})

test('manufacturing below zero HTTP: apples too few for everyone waiting go by scheduled day, an order taking its turn between deliveries (T-14)', async (t) => {
  // No apples: an order starting on the 11th, a delivery due the day before and one due the day after,
  // named so that their names run the other way round.
  const r = await basketShop(t, '0', { worker: true })
  await r.save('stock.saveWarehouse', {
    id: 'hcm',
    name: 'HCM',
    code: 'HCM',
    reservationMethod: 'at_confirm',
  })
  await r.confirmed('l-1')
  await r.transfer('a-late', 'outgoing', 'apple', '2', '2026-11-12T01:00:00.000Z')
  await r.transfer('z-early', 'outgoing', 'apple', '2', '2026-11-10T01:00:00.000Z')
  await r.app.drainJobs()
  for (const id of [await r.raw('l-1'), 'z-early', 'a-late'])
    assert.deepEqual(await r.holds(id), ['confirmed', 0, 'confirmed'], id)
  // 4 come in, enough for two: the earlier delivery, then the order; the later delivery waits.
  await r.transfer('in-1', 'incoming', 'apple', '4')
  assert.equal((await r.attempt('stock.validatePicking', { id: 'in-1' })).ok, true)
  await r.app.drainJobs()
  assert.deepEqual(await r.holds('z-early'), ['assigned', 2, 'assigned'])
  assert.deepEqual(await r.holds(await r.raw('l-1')), ['assigned', 2, 'assigned'])
  assert.deepEqual(await r.holds('a-late'), ['confirmed', 0, 'confirmed'])
  assert.deepEqual(await r.withinStock(), [4, 4])
})

test("manufacturing below zero HTTP: a transfer of a type with no warehouse other than an order's components still waits for a person, though it takes from a warehouse that reserves on its own (T-14)", async (t) => {
  const r = await basketShop(t, '0', { worker: true })
  await r.save('stock.saveWarehouse', {
    id: 'hcm',
    name: 'HCM',
    code: 'HCM',
    reservationMethod: 'at_confirm',
  })
  await r.save('stock.savePickingType', {
    id: 'loose',
    name: 'Loose',
    code: 'internal',
    defaultLocationSrcId: 'hcm:stock',
    defaultLocationDestId: 'production',
  })
  await r.confirmed('l-1')
  await r.save('stock.createPicking', {
    id: 'loose-1',
    name: 'loose-1',
    pickingTypeId: 'loose',
    locationId: 'hcm:stock',
    locationDestId: 'production',
    scheduledDate: '2026-11-10T01:00:00.000Z',
  })
  await r.save('stock.addMove', {
    id: 'loose-1-move',
    pickingId: 'loose-1',
    name: 'apple',
    productId: 'apple:default',
    productUomId: 'each',
    productUomQty: '2',
  })
  await r.save('stock.confirmPicking', { id: 'loose-1' })
  // 2 come in: the transfer is due first, yet only the order holds them on its own.
  await r.transfer('in-1', 'incoming', 'apple', '2')
  assert.equal((await r.attempt('stock.validatePicking', { id: 'in-1' })).ok, true)
  await r.app.drainJobs()
  assert.deepEqual(await r.holds('loose-1'), ['confirmed', 0, 'confirmed'])
  assert.deepEqual(await r.holds(await r.raw('l-1')), ['assigned', 2, 'assigned'])
})

test('manufacturing below zero HTTP: a record that fails after its issue went below zero keeps the stock, what others held, the short flag and the log as they were (T-11)', async (t) => {
  // 5 apples: the second order holds 2; the first makes 4 baskets, needs 8 and holds the other 3.
  const r = await basketShop(t, '5')
  await r.confirmed('l-2')
  await r.save(
    'manufacturing.saveProduction',
    r.order('l-1', { productId: 'basket:default', bomId: 'gq01', productQty: '4' }),
  )
  await r.save('manufacturing.confirmProduction', { id: 'l-1', version: 1 })
  const state = async () => ({
    stock: await r.withinStock(),
    first: await r.holds(await r.raw('l-1')),
    second: await r.holds(await r.raw('l-2')),
    lines: await r.lines('l-1'),
    reports: ((await r.app.adapter!.all(sql('SELECT id FROM manufacturing_consumption_report'))) as Row[])
      .length,
    issues: (
      (await r.app.adapter!.all(sql("SELECT id FROM stock_picking WHERE id LIKE 'l-1:consume%'"))) as Row[]
    ).length,
  })
  const before = await state()
  assert.deepEqual(before.second, ['assigned', 2, 'assigned'])
  // 6 apples used: the issue goes below zero and the second order gives back; then holding the first
  // order's components again, a step after the issue, fails.
  const assign = stockFunctions.assignPicking!
  const original = assign.handler
  let failed = 0
  assign.handler = async (ctx, args) => {
    if (String(args.id) === 'l-1:components') {
      failed++
      throw new Error('holding again failed')
    }
    return original(ctx, args)
  }
  try {
    await assert.rejects(
      r.app.client.call<Row>('manufacturing.consumeProduction', {
        id: 'l-1',
        components: [{ productId: 'apple:default', consumed: '6' }],
      }),
    )
  } finally {
    assign.handler = original
  }
  assert.equal(failed, 1, 'the step after the issue ran and failed')
  assert.deepEqual(await state(), before)
  // Recorded again with nothing failing, the use goes through below zero as it should.
  const used = await r.attempt('manufacturing.consumeProduction', {
    id: 'l-1',
    components: [{ productId: 'apple:default', consumed: '6' }],
  })
  assert.equal(used.ok, true, JSON.stringify(used))
  assert.deepEqual(await r.holds(await r.raw('l-2')), ['confirmed', 0, 'confirmed'])
  assert.equal(await r.held('apple'), -1)
})

// T-16: what a record of use leaves behind, to show a refusal kept none of it.
const recordTrail = async (r: Awaited<ReturnType<typeof shop>>, id: string) => ({
  lines: await r.lines(id),
  honey: await r.held('honey'),
  apple: await r.held('apple'),
  issues: (
    (await r.app.adapter!.all(sql(`SELECT id FROM stock_picking WHERE id LIKE ?`), [
      `${id}:consume%`,
    ])) as Row[]
  ).length,
  reports: (
    (await r.app.adapter!.all(
      sql(`SELECT id FROM manufacturing_consumption_report WHERE "productionId" = ?`),
      [id],
    )) as Row[]
  ).length,
})

test('manufacturing below zero HTTP: a lot-tracked component whose only lot is quarantined is refused, and nothing reads as used; one not tracked by lot still goes below zero (T-16)', async (t) => {
  const r = await shop(t)
  await r.save('manufacturing.saveProduction', r.order('0003', { productId: 'basket:default', bomId: null }))
  await r.save('manufacturing.confirmProduction', { id: '0003', version: 1 })
  // The way the lot page quarantines a lot: with a reason, through stock.saveLot.
  await r.save('stock.saveLot', {
    id: 'honey-lot',
    productId: 'honey:default',
    name: 'MO-01',
    quarantined: true,
    reason: 'Chờ kiểm nghiệm',
  })
  const before = await recordTrail(r, '0003')
  // Refused by the stock check, before any issue is even started.
  const create = stockFunctions.createPicking!
  const original = create.handler
  let issues = 0
  create.handler = async (ctx, args) => {
    if (String(args.id).startsWith('0003:consume')) issues++
    return original(ctx, args)
  }
  let refused: Row
  try {
    refused = await r.attempt('manufacturing.consumeProduction', {
      id: '0003',
      components: [
        { productId: 'honey:default', consumed: '1' },
        { productId: 'apple:default', consumed: '5' },
      ],
    })
  } finally {
    create.handler = original
  }
  assert.equal(issues, 0, 'no issue was started')
  assert.equal(refused.ok, false, JSON.stringify(refused))
  assert.deepEqual(
    (refused.errors as Row[]).map((error) => [error.code, (error.params as Row).available]),
    [['manufacturing.error.consumeShort', '0']],
  )
  // No issue done at 0, no line reading 1 used, no report, stock as it was.
  assert.deepEqual(await recordTrail(r, '0003'), before)
  // Apples alone, not tracked by lot, still go below zero (D-6).
  const used = await r.attempt('manufacturing.consumeProduction', {
    id: '0003',
    components: [{ productId: 'apple:default', consumed: '5' }],
  })
  assert.equal(used.ok, true, JSON.stringify(used))
  assert.deepEqual((await r.lines('0003')).apple, ['5', '2'])
  assert.equal(await r.held('apple'), -2)
})

test('manufacturing below zero HTTP: a lot quarantined between holding it and completing the issue refuses the record as the lot unavailable, not a fault, and keeps nothing (T-16)', async (t) => {
  const r = await shop(t)
  await r.save('manufacturing.saveProduction', r.order('0004', { productId: 'basket:default', bomId: null }))
  await r.save('manufacturing.confirmProduction', { id: '0004', version: 1 })
  const before = await recordTrail(r, '0004')
  // Someone quarantines the lot right after the issue holds it, before it completes.
  const assign = stockFunctions.assignPicking!
  const original = assign.handler
  let quarantined = 0
  assign.handler = async (ctx, args) => {
    const result = await original(ctx, args)
    if (String(args.id).startsWith('0004:consume')) {
      quarantined++
      await ctx.db.update('stock.Lot', { id: 'honey-lot' }, { quarantined: true })
    }
    return result
  }
  let refused: Row
  try {
    refused = await r.attempt('manufacturing.consumeProduction', {
      id: '0004',
      components: [
        { productId: 'honey:default', consumed: '1' },
        { productId: 'apple:default', consumed: '5' },
      ],
    })
  } finally {
    assign.handler = original
  }
  assert.equal(quarantined, 1, 'the issue was held, then its lot quarantined')
  assert.equal(refused.ok, false, JSON.stringify(refused))
  assert.deepEqual(
    (refused.errors as Row[]).map((error) => [error.field, error.code]),
    [['lotId', 'stock.error.lotUnavailable']],
  )
  assert.deepEqual(await recordTrail(r, '0004'), before)
})

test('manufacturing below zero HTTP: a lot quarantined after the stock check but before the issue holds it is refused as short, with nothing issued at 0 (T-16)', async (t) => {
  const r = await shop(t)
  await r.save('manufacturing.saveProduction', r.order('0005', { productId: 'basket:default', bomId: null }))
  await r.save('manufacturing.confirmProduction', { id: '0005', version: 1 })
  const before = await recordTrail(r, '0005')
  // Quarantined as the issue is confirmed: holding it then finds no lot to take.
  const confirm = stockFunctions.confirmPicking!
  const original = confirm.handler
  let quarantined = 0
  confirm.handler = async (ctx, args) => {
    if (String(args.id).startsWith('0005:consume')) {
      quarantined++
      await ctx.db.update('stock.Lot', { id: 'honey-lot' }, { quarantined: true })
    }
    return original(ctx, args)
  }
  let refused: Row
  try {
    refused = await r.attempt('manufacturing.consumeProduction', {
      id: '0005',
      components: [{ productId: 'honey:default', consumed: '1' }],
    })
  } finally {
    confirm.handler = original
  }
  assert.equal(quarantined, 1)
  assert.equal(refused.ok, false, JSON.stringify(refused))
  assert.deepEqual(
    (refused.errors as Row[]).map((error) => [error.code, (error.params as Row).available]),
    [['manufacturing.error.consumeShort', '0']],
  )
  assert.deepEqual(await recordTrail(r, '0005'), before)
})
