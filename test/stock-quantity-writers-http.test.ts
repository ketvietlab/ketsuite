import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { boot } from './fixtures/sale/commerce.ts'
import { resizeMoveDemand } from '../packages/ketsuite/src/modules/stock/move-demand.ts'
import { quantityText } from '../packages/ketsuite/src/modules/stock/quantity-text.ts'

async function seed(t: TestContext) {
  const r = await boot(t)
  await r.save('uom.saveUnit', { id: 'kg', name: 'Kilogram', relativeFactor: '1' })
  await r.save('uom.saveUnit', { id: 'g', name: 'Gram', relativeUomId: 'kg', relativeFactor: '0.001' })
  // Legacy high-precision unit data exercises the downstream quantity writers.
  await r.app.adapter!.run("UPDATE uom_unit SET rounding = '0.000000001'")
  for (const id of ['goods', 'raw', 'byproduct'])
    await r.save('product.saveRecord', {
      id,
      name: id,
      defaultCode: id.toUpperCase(),
      type: 'goods',
      uomId: 'kg',
      isStorable: true,
      purchaseOk: true,
      saleOk: true,
    })
  await r.save('stock.saveWarehouse', { id: 'wh', name: 'Warehouse', code: 'WH' })
  await r.save('stock.saveLocation', { id: 'inventory', name: 'Inventory', usage: 'inventory' })
  await r.save('stock.saveLocation', { id: 'production', name: 'Production', usage: 'production' })
  const adjust = (id: string, countedQuantity: string) =>
    r.save('stock.adjustInventory', {
      id,
      productId: 'goods:default',
      productUomId: 'kg',
      locationId: 'wh:stock',
      inventoryLocationId: 'inventory',
      countedQuantity,
    })
  const rows = (table: string) => r.app.adapter!.all(`SELECT * FROM ${table}`)
  const picking = async (id: string, quantity: string, type = 'outgoing') => {
    await r.save('stock.createPicking', { id, name: id, pickingTypeId: `wh:${type}` })
    await r.save('stock.addMove', {
      id: `${id}:move`,
      pickingId: id,
      name: id,
      productId: 'goods:default',
      productUomId: 'kg',
      productUomQty: quantity,
    })
    await r.save('stock.confirmPicking', { id })
  }
  return { ...r, adjust, rows, picking }
}

test('#2130 resize demand stores the positive floating remainder as zero; the formatter also removes the negative residue', async () => {
  const residue = 0.3 - 0.1 - 0.2
  assert.ok(residue < 0 && residue > -3e-17)
  assert.equal(quantityText(residue), '0')
  let patch: Row = {}
  const ctx = {
    db: {
      select: async (model: string) => (model === 'stock.Move' ? [{ id: 'move', state: 'confirmed' }] : []),
      update: async (_model: string, _where: Row, values: Row) => {
        patch = values
      },
    },
  } as unknown as Ctx
  await resizeMoveDemand(ctx, 'move', -residue)
  assert.equal(patch.productUomQty, '0')
})

test('#2130 inventory subtraction and converted moves store plain quantities', async (t) => {
  const r = await seed(t)
  await r.adjust('opening', '0.3')
  await r.adjust('difference', '0.1')
  const move = (await r.rows('stock_move')).find((row) => row.id === 'difference')!
  assert.equal(move.productUomQty, '0.2')
  assert.equal(move.quantity, '0.2')
  assert.equal((await r.rows('stock_move_line')).find((row) => row.id === 'difference:line')!.quantity, '0.2')
  await r.save('stock.addMove', {
    id: 'tiny',
    name: 'Tiny conversion',
    productId: 'goods:default',
    productUomId: 'g',
    productUomQty: '0.000001',
    locationId: 'wh:stock',
    locationDestId: 'inventory',
  })
  assert.equal((await r.rows('stock_move')).find((row) => row.id === 'tiny')!.productUomQty, '0.000000001')
})

test('#2130 picked sums and reservation shortages are canonical decimals', async (t) => {
  const r = await seed(t)
  await r.adjust('opening', '0.1')
  await r.picking('delivery', '0.3')
  const assigned = await r.save('stock.assignPicking', { id: 'delivery' })
  assert.equal((assigned.shortages as Row[])[0]!.quantity, '0.2')
  await r.adjust('more-stock', '0.3')
  await r.save('stock.saveMoveLine', {
    id: (assigned.allocations as Row[])[0]!.id,
    moveId: 'delivery:move',
    quantity: '0.1',
    picked: true,
  })
  await r.save('stock.saveMoveLine', {
    id: 'picked-b',
    moveId: 'delivery:move',
    quantity: '0.2',
    picked: true,
  })
  await r.save('stock.unreservePicking', { id: 'delivery' })
  assert.equal((await r.rows('stock_move')).find((row) => row.id === 'delivery:move')!.quantity, '0.3')
})

test('#2130 a partial customer return stores the remaining decimal without binary tails', async (t) => {
  const r = await seed(t)
  await r.adjust('opening', '0.3')
  await r.picking('delivery', '0.3')
  await r.save('stock.assignPicking', { id: 'delivery' })
  await r.save('stock.completePicking', { id: 'delivery', createBackorder: false })
  await r.save('stock.createReturn', { id: 'delivery', returnId: 'first' })
  await r.save('stock.saveMoveLine', { id: 'returned', moveId: 'first:delivery:move', quantity: '0.1' })
  await r.save('stock.completePicking', { id: 'first', createBackorder: false })
  await r.save('stock.createReturn', { id: 'delivery', returnId: 'rest' })
  assert.equal(
    (await r.rows('stock_move')).find((row) => row.id === 'rest:delivery:move')!.productUomQty,
    '0.2',
  )
})

test('#2130 count adjustments preserve the exact decimal difference', async (t) => {
  const r = await seed(t)
  await r.adjust('opening', '0.3')
  await r.save('stock.startCountSession', { id: 'count', warehouseId: 'wh' })
  const detail = await r.call('stock.getCountSession', { id: 'count' })
  const line = (detail.lines as Row[])[0]!
  await r.save('stock.saveCountLines', {
    id: 'count',
    lines: [{ lineId: line.id, counted: '0.1', reasonCode: 'other', reason: 'Counted' }],
  })
  await r.save('stock.submitCountSession', { id: 'count' })
  const approved = await r.fixture('stock.approveCountSession', { id: 'count' })
  assert.notEqual(approved.ok, false, JSON.stringify(approved))
  const move = (await r.rows('stock_move')).find((row) => row.id === `${line.id}:move`)!
  assert.equal(move.productUomQty, '0.2')
  assert.equal(move.quantity, '0.2')
  assert.equal((await r.rows('stock_move_line')).find((row) => row.id === `${line.id}:line`)!.quantity, '0.2')
})

for (const target of ['bom', 'component', 'byproduct', 'production'] as const)
  test(`#2130 manufacturing ${target} conversion stores a billionth of a kilogram`, async (t) => {
    const r = await seed(t)
    await r.save('manufacturing.saveBom', {
      id: 'bom',
      code: 'BOM',
      productId: 'goods:default',
      productQty: target === 'bom' ? '0.000001' : '1',
      productUomId: target === 'bom' ? 'g' : 'kg',
      lines: [
        {
          id: 'component',
          productId: 'raw:default',
          productQty: target === 'component' ? '0.000001' : '1',
          productUomId: target === 'component' ? 'g' : 'kg',
        },
      ],
      byproducts: [
        {
          id: 'byproduct',
          productId: 'byproduct:default',
          productQty: target === 'byproduct' ? '0.000001' : '1',
          productUomId: target === 'byproduct' ? 'g' : 'kg',
        },
      ],
    })
    if (target === 'production')
      await r.save('manufacturing.saveProduction', {
        id: 'production',
        name: 'Production',
        scheduledStart: '2030-01-01T00:00:00.000Z',
        bomId: 'bom',
        productQty: '0.000001',
        productUomId: 'g',
        sourceLocationId: 'wh:stock',
        destinationLocationId: 'wh:stock',
        productionLocationId: 'production',
      })
    const table = {
      bom: 'manufacturing_bom',
      component: 'manufacturing_bom_line',
      byproduct: 'manufacturing_byproduct',
      production: 'manufacturing_production',
    }[target]
    assert.equal((await r.rows(table))[0]!.productQty, '0.000000001')
  })

test('#2130 replenishment drafts manufacture demand in a plain decimal', async (t) => {
  const r = await seed(t)
  await r.save('manufacturing.saveBom', {
    id: 'bom',
    code: 'BOM',
    productId: 'goods:default',
    productQty: '1',
    productUomId: 'kg',
    lines: [],
  })
  await r.save('stock.saveOrderpoint', {
    id: 'point',
    productId: 'goods:default',
    warehouseId: 'wh',
    locationId: 'wh:stock',
    minQuantity: '0.000000001',
    maxQuantity: '0.000000003',
    source: 'manufacture',
    leadDays: 0,
  })
  const run = await r.save('stock.runOrderpoint', { id: 'point', moveId: 'tiny-run' })
  assert.equal(run.quantity, '0.000000003')
  assert.equal((await r.rows('manufacturing_production'))[0]!.productQty, '0.000000003')
})

test('#2130 scrap quantities discard binary tails before writing stock documents', async (t) => {
  const r = await seed(t)
  await r.adjust('opening', '1')
  await r.save('stock.saveScrap', {
    id: 'scrap',
    warehouseId: 'wh',
    productId: 'goods:default',
    quantity: '0.30000000000000004',
    reason: 'damaged',
  })
  assert.equal((await r.rows('stock_scrap'))[0]!.quantity, '0.3')
  await r.save('stock.validateScrap', { id: 'scrap' })
  const move = (await r.rows('stock_move')).find((row) => row.id === 'scrap:move')!
  assert.equal(move.productUomQty, '0.3')
  assert.equal(move.quantity, '0.3')
})
