import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import {
  manufactureReplenishment,
  moduleWithSaleDeliveries,
  stockWithHandOverBelowZero,
  stockWithProductSuppliers,
} from '../packages/ketsuite/src/index.ts'
import { seed } from './fixtures/stock/delivery.ts'
import { sql } from './fixtures/stock/landed-costs.ts'

/**
 * A delivery handed over short of stock (owner 22-11-2026): when the deployment's trusted policy says a
 * delivery may, its hand-over completes it whole, and what the warehouse lacks of a product not tracked by
 * lot goes below zero through M11's one path (`<moveId>:below-zero`). A later receipt levels quantity and
 * value. Nothing in a request asks for it; without the policy's yes, or for a lot-tracked product, the
 * parcel still waits for its goods. Here the policy says yes for the deliveries the test names.
 */

/** Commerce's Stock, with a policy that lets the named deliveries go below zero. */
function stockAllowing(pickings: Set<string>) {
  const policy = async (ctx: Ctx, picking: Row) => {
    // The policy runs on the server, inside the hand-over's own context.
    assert.ok(ctx.db, 'the policy reads through the call’s context')
    return pickings.has(String(picking.id))
  }
  return moduleWithSaleDeliveries(
    stockWithHandOverBelowZero(stockWithProductSuppliers({ make: manufactureReplenishment }), policy, [
      'read:stock.Move',
    ]),
    ['completePicking', 'validatePicking', 'handOverShipment', 'handOverShipments'],
  )
}

async function shop(t: TestContext, options: { allow?: boolean; opening?: string; lot?: boolean } = {}) {
  const allowed = new Set<string>(options.allow === false ? [] : ['order:delivery'])
  const r = await seed(t, { cost: '100000', opening: options.opening ?? '1', stock: stockAllowing(allowed) })
  if (options.lot)
    await r.save('stock.configureProduct', { templateId: 'goods', isStorable: true, tracking: 'lot' })
  /** What the warehouse holds of the product, and what the books value it at. */
  const held = async () =>
    (
      await r.app.adapter!.all(
        sql(`SELECT q.quantity FROM stock_quant q WHERE q."productId" = ? AND q."locationId" = 'wh:stock'`),
        [r.productId],
      )
    ).reduce((sum, row) => sum + Number(row.quantity), 0)
  const valued = async () => {
    const [row] = await r.app.adapter!.all(
      sql(`SELECT quantity, value FROM stock_product_valuation WHERE "productId" = ?`),
      [r.productId],
    )
    return [Number(row?.quantity ?? 0), Number(row?.value ?? 0)]
  }
  const lines = async (pickingId = 'order:delivery') =>
    (
      await r.app.adapter!.all(
        sql(`SELECT id, quantity FROM stock_move_line WHERE "pickingId" = ? ORDER BY id`),
        [pickingId],
      )
    ).map((row): [string, number] => [String(row.id), Number(row.quantity)])
  const picking = async (id = 'order:delivery') => (await r.call('stock.getPicking', { id })) as Row
  const moveId = async (id = 'order:delivery') => String(((await picking(id)).moves as Row[])[0]!.id)
  const booked = async (id = 'parcel', pickingId = 'order:delivery') => {
    await r.save('stock.createShipment', { id, pickingId })
    await r.save('stock.bookShipment', { id, weight: '1' })
    await r.reserve(pickingId)
  }
  const queued = async (pickingId = 'order:delivery') =>
    ((await r.call('stock.listDispatchQueue', {})) as unknown as Row[]).find((row) => row.id === pickingId)
      ?.status
  const delivered = async () =>
    Number(
      (await r.app.adapter!.all(sql(`SELECT "qtyDelivered" FROM sale_order_line WHERE id = ?`), ['line']))[0]!
        .qtyDelivered,
    )
  /** A second order of 5, paid on delivery like the first, its delivery confirmed. */
  const secondOrder = async () => {
    await r.save('sale.createOrder', { id: 'order2', partnerId: 'buyer', warehouseId: 'wh' })
    await r.call('sale.addLine', {
      id: 'line2',
      orderId: 'order2',
      productId: r.productId,
      productUomId: 'each',
      productUomQty: '5',
      priceUnit: '150000',
    })
    await r.app.adapter!.run(sql(`UPDATE sale_order SET "paymentTermId" = ? WHERE id = ?`), ['now', 'order2'])
    await r.save('sale.confirmOrder', { id: 'order2' })
    await r.save('stock.confirmPicking', { id: 'order2:delivery' })
  }
  return { ...r, allowed, held, valued, lines, picking, moveId, booked, queued, delivered, secondOrder }
}

test('hand-over below zero: a delivery the policy allows completes whole, the shortfall below zero', async (t) => {
  const r = await shop(t)
  await r.booked()
  // One on the shelf, two ordered: the parcel is ready all the same.
  assert.equal((await r.shipment()).ready, true)
  assert.equal(await r.queued(), 'toHandOver')

  r.done(await r.call('stock.handOverShipment', { id: 'parcel' }))
  assert.equal((await r.picking()).state, 'done')
  assert.equal((await r.shipment()).state, 'shipping')
  const move = await r.moveId()
  const lines = await r.lines()
  assert.deepEqual(
    lines.filter(([id]) => id === `${move}:below-zero`),
    [[`${move}:below-zero`, 1]],
    'what the shelf lacked is on the M11 line',
  )
  assert.equal(
    lines.reduce((sum, [, quantity]) => sum + Number(quantity), 0),
    2,
    'the whole order left',
  )
  assert.equal(await r.held(), -1)
  assert.deepEqual(await r.valued(), [-1, -100000])
  assert.equal(await r.delivered(), 2, 'the order counts both delivered')
  assert.equal(
    (
      await r.app.adapter!.all(sql(`SELECT id FROM stock_picking WHERE "backorderId" = ?`), [
        'order:delivery',
      ])
    ).length,
    0,
    'nothing is split off to wait',
  )

  // Replaying the hand-over moves nothing more.
  r.done(await r.call('stock.handOverShipment', { id: 'parcel' }))
  assert.equal(await r.held(), -1)
  assert.equal((await r.lines()).length, lines.length)

  // A receipt that covers it levels the shelf and the books, at cost.
  await r.save('stock.createPicking', { id: 'in-1', name: 'in-1', pickingTypeId: 'wh:incoming' })
  await r.save('stock.addMove', {
    id: 'in-1-move',
    pickingId: 'in-1',
    name: 'goods',
    productId: r.productId,
    productUomId: 'each',
    productUomQty: '3',
  })
  await r.save('stock.confirmPicking', { id: 'in-1' })
  await r.save('stock.saveMoveLine', { id: 'in-1-line', moveId: 'in-1-move', quantity: '3' })
  await r.save('stock.completePicking', { id: 'in-1', createBackorder: false })
  assert.equal(await r.held(), 2)
  assert.deepEqual(await r.valued(), [2, 200000], 'the books hold what the shelf holds, at 100 000 each')
  const layers = await r.app.adapter!.all(
    sql(`SELECT quantity, value FROM stock_valuation_layer WHERE "productId" = ?`),
    [r.productId],
  )
  assert.deepEqual(
    [
      layers.reduce((sum, row) => sum + Number(row.quantity), 0),
      layers.reduce((sum, row) => sum + Number(row.value), 0),
    ],
    [2, 200000],
    'the layers add up to the same',
  )
})

test('hand-over below zero: without the policy’s yes the parcel still waits for its goods', async (t) => {
  const r = await shop(t, { allow: false })
  await r.booked()
  assert.equal((await r.shipment()).ready, false)
  assert.equal(await r.queued(), 'waiting')
  assert.deepEqual(r.refusal(await r.call('stock.handOverShipment', { id: 'parcel' })), [
    'id',
    'stock.error.shipmentNotReady',
  ])
  assert.notEqual((await r.picking()).state, 'done')
  assert.equal(await r.held(), 1)
  assert.equal((await r.shipment()).state, 'booked')
})

test('hand-over below zero: nothing in the request turns it on', async (t) => {
  const r = await shop(t, { allow: false })
  await r.booked()
  // The functions take no such input at all.
  for (const extra of [{ belowZero: true }, { options: { belowZero: true } }])
    await assert.rejects(r.call('stock.handOverShipment', { id: 'parcel', ...extra }), /unknown input/)
  await assert.rejects(
    r.call('stock.handOverShipments', { ids: ['parcel'], belowZero: true }),
    /unknown input/,
  )
  assert.equal(await r.held(), 1)
  assert.notEqual((await r.picking()).state, 'done')
})

test('hand-over below zero: a lot-tracked product still waits to be held, as M11 refuses it', async (t) => {
  const r = await shop(t, { opening: '0', lot: true })
  await r.booked()
  assert.equal((await r.shipment()).ready, false)
  assert.equal(await r.queued(), 'waiting')
  assert.deepEqual(r.refusal(await r.call('stock.handOverShipment', { id: 'parcel' })), [
    'id',
    'stock.error.shipmentNotReady',
  ])
  assert.notEqual((await r.picking()).state, 'done')
  assert.deepEqual(await r.lines(), [])
})

test('hand-over below zero: a delivery from a location the company does not hold stock in still waits', async (t) => {
  const r = await shop(t)
  // M11 takes below zero only what an owned (internal) location lacks: a delivery out of transit is not one.
  await r.save('stock.saveLocation', { id: 'transit', name: 'Transit', usage: 'transit' })
  await r.app.adapter!.run(sql(`UPDATE stock_move SET "locationId" = ? WHERE "pickingId" = ?`), [
    'transit',
    'order:delivery',
  ])
  await r.booked()
  assert.equal((await r.shipment()).ready, false)
  assert.deepEqual(r.refusal(await r.call('stock.handOverShipment', { id: 'parcel' })), [
    'id',
    'stock.error.shipmentNotReady',
  ])
  assert.notEqual((await r.picking()).state, 'done')
  assert.deepEqual(await r.lines(), [])
})

test('hand-over below zero: a batch hands over the allowed parcel short and says why the other waits', async (t) => {
  const r = await shop(t)
  await r.secondOrder()
  await r.booked()
  await r.booked('parcel2', 'order2:delivery')
  assert.equal(await r.queued('order2:delivery'), 'waiting')

  const answer = (await r.call('stock.handOverShipments', { ids: ['parcel', 'parcel2'] })) as Row
  assert.deepEqual(
    (answer.done as Row[]).map((row) => row.id),
    ['parcel'],
  )
  assert.deepEqual(
    (answer.skipped as Row[]).map((row) => [row.id, row.reason]),
    [['parcel2', 'waitingGoods']],
  )
  assert.equal((await r.picking()).state, 'done')
  assert.notEqual((await r.picking('order2:delivery')).state, 'done')
  assert.equal(await r.held(), -1)
})

/** A driver's advance at hand-over: a cash fund the carrier's driver advances the order's COD from. */
async function withFund(r: Awaited<ReturnType<typeof shop>>) {
  for (const [id, accountType] of [
    ['cash', 'asset_cash'],
    ['staff-cash', 'asset_current'],
    ['advance', 'liability_current'],
    ['transit', 'asset_current'],
  ] as const)
    await r.save('account.saveAccount', {
      id,
      code: id.replaceAll('-', '.'),
      name: id,
      accountType,
      reconcile: id === 'staff-cash',
    })
  await r.save('account.saveJournal', {
    id: 'cash',
    name: 'Cash',
    code: 'CSH',
    type: 'cash',
    defaultAccountId: 'cash',
  })
  const fund = await r.save('sale.saveBranchFund', {
    branchId: 'root:acme',
    journalId: 'cash',
    receivableAccountId: '131',
    employeeAccountId: 'staff-cash',
    advanceAccountId: 'advance',
    transitAccountId: 'transit',
    cashLimit: '10000000',
    differenceLimit: '50000',
  })
  await r.save('stock.saveCarrier', { id: 'ghn', codModes: ['carrier', 'advance', 'staff'] })
  const advanced = async (id: string, pickingId: string, amount: string) => {
    await r.save('stock.createShipment', { id, pickingId })
    r.done(
      await r.call('stock.changeShipmentCodMode', {
        id,
        expectedRevision: (await r.shipment(id)).revision,
        codMode: 'advance',
        fundId: fund.id,
        advanceAmount: amount,
      }),
    )
    await r.save('stock.bookShipment', { id, weight: '1' })
    await r.reserve(pickingId)
  }
  const balance = async (accountId: string) =>
    (
      await r.app.adapter!.all(sql(`SELECT balance FROM account_move_line WHERE "accountId" = ?`), [
        accountId,
      ])
    ).reduce((sum, row) => sum + Number(row.balance), 0)
  return { fund, advanced, balance }
}

test('hand-over below zero: a driver’s advance and the short delivery commit together, once', async (t) => {
  const r = await shop(t)
  const { advanced, balance } = await withFund(r)
  await advanced('parcel', 'order:delivery', '300000')
  const receipt = {
    ids: ['parcel'],
    receiptId: 'receipt-1',
    handedBy: 'Driver',
    amount: '300000',
    allocations: [{ shipmentId: 'parcel', amount: '300000' }],
  }
  const answer = (await r.call('stock.handOverShipments', receipt)) as Row
  r.done(answer)
  assert.equal((await r.picking()).state, 'done')
  assert.equal(await r.held(), -1)
  assert.equal(await balance('cash'), 300000)
  const parcel = await r.shipment()
  assert.equal(parcel.state, 'shipping')
  assert.ok(parcel.advanceEntryId, 'the advance is posted with the hand-over')

  // The same receipt again changes nothing: no second advance, nothing more below zero.
  const again = (await r.call('stock.handOverShipments', receipt)) as Row
  assert.equal(again.duplicate, true, JSON.stringify(again))
  assert.equal(await balance('cash'), 300000)
  assert.equal(await r.held(), -1)
  // A plain hand-over of the same parcel is a replay too.
  r.done(await r.call('stock.handOverShipment', { id: 'parcel' }))
  assert.equal(await balance('cash'), 300000)
})

test('hand-over below zero: a receipt that fails on one parcel takes no stock below zero for the other', async (t) => {
  const r = await shop(t)
  const { advanced, balance } = await withFund(r)
  await r.secondOrder()
  await advanced('parcel', 'order:delivery', '300000')
  // The second delivery is short and the policy does not allow it: the whole receipt is refused.
  await advanced('parcel2', 'order2:delivery', '100000')
  const answer = (await r.call('stock.handOverShipments', {
    ids: ['parcel', 'parcel2'],
    receiptId: 'receipt-2',
    handedBy: 'Driver',
    amount: '400000',
    allocations: [
      { shipmentId: 'parcel', amount: '300000' },
      { shipmentId: 'parcel2', amount: '100000' },
    ],
  })) as Row
  assert.deepEqual(r.refusal(answer), ['id', 'stock.error.shipmentNotReady'], JSON.stringify(answer))
  assert.notEqual((await r.picking()).state, 'done', 'the first delivery rolls back with the receipt')
  assert.equal(await r.held(), 1)
  assert.deepEqual(
    (await r.lines()).filter(([id]) => id.endsWith(':below-zero')),
    [],
  )
  assert.equal(await balance('cash'), 0)
  assert.equal((await r.shipment()).state, 'booked')
})
