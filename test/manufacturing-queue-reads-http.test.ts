import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Row } from '@ketvietlab/ketjs'
import { boot } from './fixtures/sale/commerce.ts'

/**
 * #2247 review: the production queue reads every order's links to its moves once for the whole page,
 * not once per order, and still reads an order that used stock below zero as short.
 */
test('manufacturing queue reads HTTP: the queue reads the links of all its orders at once, and flags the one used below zero', async (t) => {
  const r = await boot(t)
  await r.save('stock.saveWarehouse', { id: 'hcm', name: 'HCM', code: 'HCM' })
  await r.save('stock.saveLocation', { id: 'production', name: 'Sản xuất', usage: 'production' })
  await r.save('stock.saveLocation', { id: 'count', name: 'Kiểm kê', usage: 'inventory' })
  for (const [id, name, stock] of [
    ['apple', 'Táo', '20'],
    ['basket', 'Giỏ quà', null],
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
  await r.save('manufacturing.saveBom', {
    id: 'gq01',
    code: 'GQ-01',
    productId: 'basket:default',
    productQty: '1',
    productUomId: 'each',
    lines: [{ id: 'gq01-apple', productId: 'apple:default', productQty: '2', productUomId: 'each' }],
  })
  const ids = ['0001', '0002', '0003', '0004', '0005', '0006']
  for (const id of ids) {
    await r.save('manufacturing.saveProduction', {
      id,
      name: `HCM/SX/${id}`,
      bomId: 'gq01',
      productQty: '1',
      productUomId: 'each',
      sourceLocationId: 'hcm:stock',
      productionLocationId: 'production',
      destinationLocationId: 'hcm:stock',
      scheduledStart: '2026-11-11T01:00:00.000Z',
    })
  }
  // 0002 uses more apples than there are and goes below zero; the others are confirmed after it.
  await r.save('manufacturing.confirmProduction', { id: '0002', version: 1 })
  await r.save('manufacturing.consumeProduction', {
    id: '0002',
    components: [{ productId: 'apple:default', consumed: '25' }],
  })
  for (const id of ['0001', '0003', '0004'])
    await r.save('manufacturing.confirmProduction', { id, version: 1 })
  // T-16: a closed order, done and cancelled, has links the queue no longer reads.
  await r.save('manufacturing.confirmProduction', { id: '0005', version: 1 })
  await r.save('manufacturing.consumeProduction', {
    id: '0005',
    components: [{ productId: 'apple:default', consumed: '2' }],
  })
  await r.save('manufacturing.completeProduction', {
    id: '0005',
    version: (await r.call('manufacturing.getProduction', { id: '0005' })).version,
  })
  await r.save('manufacturing.confirmProduction', { id: '0006', version: 1 })
  await r.save('manufacturing.cancelProduction', { id: '0006', version: 2 })
  const closedLinks = (
    (await r.app.adapter!.all(
      `SELECT id FROM manufacturing_production_move WHERE "productionId" IN ('0005', '0006')`,
    )) as Row[]
  ).length
  assert.ok(closedLinks > 0, 'the closed orders have links')

  const adapter = r.app.adapter!
  const all = adapter.all.bind(adapter)
  let reads = 0
  const read: Row[] = []
  adapter.all = (async (sql: string, params?: unknown[]) => {
    const rows = await all(sql, params)
    if (/manufacturing_production_move/.test(sql)) {
      reads++
      read.push(...(rows as Row[]))
    }
    return rows
  }) as typeof adapter.all
  let queue: Row[]
  try {
    queue = (await r.call('manufacturing.productionQueue', {})) as unknown as Row[]
  } finally {
    adapter.all = all
  }
  assert.equal(reads, 1, 'one read of the links for the whole queue')
  assert.ok(read.length > 0, 'the open orders links are read')
  assert.deepEqual(
    read.filter((link) => ['0005', '0006'].includes(String(link.productionId))),
    [],
    'no link of a closed order is read',
  )
  assert.deepEqual(
    queue
      .filter((row) => ids.includes(String(row.id)))
      .map((row) => [row.id, row.shortUsed])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    [
      ['0001', false],
      ['0002', true],
      ['0003', false],
      ['0004', false],
      ['0005', undefined],
      ['0006', undefined],
    ],
  )
})
