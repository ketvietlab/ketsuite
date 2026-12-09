import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defineFn, defineModule } from '@ketvietlab/ketjs'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { functions as stockFunctions } from '../packages/ketsuite/src/modules/stock/functions.ts'
import { stockFunctionSpecs } from '../packages/ketsuite/src/modules/stock/index.ts'
import { boot } from './fixtures/sale/commerce.ts'
// After the fixture, which loads the modules in the order they import each other.
import { atomically } from '../packages/ketsuite/src/modules/manufacturing/functions/shared.ts'
import { PickingConflict } from '../packages/ketsuite/src/modules/stock/inventory-validation.ts'
import { LotRefused } from '../packages/ketsuite/src/modules/stock/lot-policy.ts'

/**
 * #2244 review, finding 4: a change to an order's lines saved with a record of use is one
 * transaction with it. When the record fails after the lines were changed, the lines stay as they
 * were, the line given up still holds its stock, and no transfer or record of use is left behind.
 */
const basketOrder = async (t: Parameters<typeof boot>[0]) => {
  const r = await boot(t)
  await r.save('stock.saveWarehouse', { id: 'hcm', name: 'HCM', code: 'HCM' })
  await r.save('stock.saveLocation', { id: 'production', name: 'Sản xuất', usage: 'production' })
  await r.save('stock.saveLocation', { id: 'count', name: 'Kiểm kê', usage: 'inventory' })
  for (const [id, name, stock] of [
    ['apple', 'Táo', '50'],
    ['pear', 'Lê', '50'],
    ['kiwi', 'Kiwi', '10'],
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
  await r.save('manufacturing.saveBom', {
    id: 'gq01',
    code: 'GQ-01',
    productId: 'basket:default',
    productQty: '1',
    productUomId: 'each',
    lines: [
      { id: 'gq01-apple', productId: 'apple:default', productQty: '2', productUomId: 'each' },
      { id: 'gq01-pear', productId: 'pear:default', productQty: '1', productUomId: 'each' },
    ],
  })
  await r.save('manufacturing.saveProduction', {
    id: '0007',
    name: 'HCM/SX/0007',
    bomId: 'gq01',
    productQty: '1',
    productUomId: 'each',
    sourceLocationId: 'hcm:stock',
    productionLocationId: 'production',
    destinationLocationId: 'hcm:stock',
    scheduledStart: '2026-11-11T01:00:00.000Z',
  })
  await r.save('manufacturing.confirmProduction', { id: '0007', version: 1 })
  const lines = async () =>
    ((await r.call('manufacturing.getConsumption', { id: '0007' })).components as Row[]).map((line) => [
      line.productId,
      line.need,
      line.consumed,
      line.extra,
    ])
  const pearMove = async () =>
    (
      (await r.app.adapter!.all(
        'SELECT state FROM stock_move WHERE "productId" = \'pear:default\' AND "pickingId" = \'0007:components\'',
      )) as Row[]
    ).map((move) => move.state)
  const recorded = async () => ({
    pickings: (
      (await r.app.adapter!.all("SELECT id FROM stock_picking WHERE id LIKE '0007:consume%'")) as Row[]
    ).length,
    reports: ((await r.app.adapter!.all('SELECT id FROM manufacturing_consumption_report')) as Row[]).length,
    added: ((await r.app.adapter!.all('SELECT id FROM manufacturing_added_component')) as Row[]).length,
  })
  return { ...r, lines, pearMove, recorded }
}

/** The pear line swapped for kiwi, with kiwi used, as the order page's grid posts it. */
const swapAndUse = {
  id: '0007',
  removed: ['pear:default'],
  components: [{ productId: 'kiwi:default', consumed: '3' }],
}

test('manufacturing consume atomic HTTP: a record that fails after the lines changed keeps the lines as they were', async (t) => {
  const r = await basketOrder(t)
  const before = { lines: await r.lines(), pear: await r.pearMove(), recorded: await r.recorded() }
  assert.deepEqual(before.lines, [
    ['apple:default', '2', '0', false],
    ['pear:default', '1', '0', false],
  ])
  assert.notDeepEqual(before.pear, ['cancel'])

  // The step that writes the record's transfer fails, after the swap was written.
  const addMove = stockFunctions.addMove!
  const original = addMove.handler
  addMove.handler = async () => {
    throw new Error('the record of use failed')
  }
  try {
    await assert.rejects(r.app.client.call<Row>('manufacturing.consumeProduction', swapAndUse))
  } finally {
    addMove.handler = original
  }
  assert.deepEqual(await r.lines(), before.lines)
  assert.deepEqual(await r.pearMove(), before.pear)
  assert.deepEqual(await r.recorded(), before.recorded)

  // Saved again with nothing failing, the swap and the use both stay.
  const saved = (await r.app.client.call<Row>('manufacturing.consumeProduction', swapAndUse)).value
  assert.equal(saved.ok, true)
  assert.deepEqual(
    (await r.lines()).sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    [
      ['apple:default', '2', '0', false],
      ['kiwi:default', '0', '3', true],
    ],
  )
  assert.deepEqual(await r.pearMove(), ['cancel'])
  assert.deepEqual(await r.recorded(), { pickings: 1, reports: 1, added: 1 })
  // The record of that use names the line swapped out and the one swapped in (#2249, F4).
  const [report] = (await r.call('manufacturing.listConsumptionReports', {
    productionId: '0007',
  })) as unknown as Row[]
  assert.deepEqual(report!.changes, {
    removed: [{ productId: 'pear:default', uomId: 'each' }],
    added: [{ productId: 'kiwi:default', uomId: 'each' }],
  })
  const page = await (await r.app.client.get('/admin/manufacturing/orders/0007?lang=vi')).text()
  assert.ok(/Bỏ Lê · Thêm Kiwi · Kiwi: 3 Each/.test(page), 'the swap shows on the order page')
})

test('manufacturing consume atomic HTTP: a refusal from a step the record catches and goes on from fails the whole', async (t) => {
  const r = await basketOrder(t)
  const before = { lines: await r.lines(), pear: await r.pearMove(), recorded: await r.recorded() }
  // Holding the order's components again after the record is refused inside its own transaction,
  // as a stock position changed under it would be: the record and the swap both go.
  const assign = stockFunctions.assignPicking!
  const original = assign.handler
  assign.handler = async (ctx, args) => {
    if (String(args.id) === '0007:components')
      await ctx
        .tx(async () => {
          throw new Error('stock position changed')
        })
        .catch(() => null)
    return original(ctx, args)
  }
  let refused: Row
  try {
    refused = await r.app.client.call<Row>('manufacturing.consumeProduction', swapAndUse).then(
      (result) => result.value,
      (error: unknown) => ({ ok: false, error: String(error) }),
    )
  } finally {
    assign.handler = original
  }
  assert.equal(refused.ok, false)
  assert.deepEqual(await r.lines(), before.lines)
  assert.deepEqual(await r.pearMove(), before.pear)
  assert.deepEqual(await r.recorded(), before.recorded)
})

// One transaction the way Manufacturing runs a record of use, around steps that open their own.
const location = (ctx: Ctx, id: string) =>
  stockFunctionSpecs.saveLocation!.handler(ctx, { id, name: id, usage: 'internal' }) as Promise<Row>
const probe = defineModule({
  name: 'manufacturing_atomic_probe',
  depends: ['stock'],
  functions: {
    run: defineFn({
      input: { outcome: 'text' },
      effects: stockFunctionSpecs.saveLocation!.effects,
      handler: async (ctx, args) =>
        atomically(ctx, async (tx) => {
          await location(tx, 'probe-outer')
          // A step of its own transaction joins this one, and so does one inside a joined run.
          await tx.tx((step) => location(step, 'probe-step'))
          await atomically(tx, (inner) => location(inner, 'probe-inner'))
          // T-16: a step that throws, caught by its caller the way stock's own functions catch it.
          const thrown = {
            lot: () => new LotRefused('lotId', 'lotUnavailable'),
            conflict: () => new PickingConflict(),
            fault: () => new Error('a fault in a step'),
          }[String(args.outcome).split('-')[0]!]
          if (thrown) {
            const caught = await tx
              .tx(async (step) => {
                await location(step, 'probe-thrown')
                throw thrown()
              })
              .catch((error: unknown) =>
                error instanceof LotRefused
                  ? error.result
                  : { ok: false, errors: [{ field: 'state', message: 'transfer đã thay đổi, hãy tải lại' }] },
              )
            return String(args.outcome).endsWith('-ignored') ? { ok: true } : caught
          }
          return args.outcome === 'refused'
            ? { ok: false, errors: [{ field: 'id', code: 'refused' }] }
            : { ok: true }
        }),
    }),
  },
})

test('manufacturing consume atomic HTTP: a refusal returned after writing keeps none of what was written', async (t) => {
  const r = await boot(t, {
    probe: {
      modules: [probe],
      permissions: {
        manufacturing_atomic_probe: {
          posture: 'internal/headless',
          owner: 'manufacturing_atomic_probe',
          bundles: {},
          functions: {},
          exemptions: {
            'manufacturing_atomic_probe.run': {
              reason: 'internal-route',
              authority: 'test probe of manufacturing atomically',
            },
          },
        },
      },
    },
  })
  const run = async (outcome: string) =>
    (
      await r.app.fixture.call<Row>(
        'manufacturing_atomic_probe.run',
        { outcome },
        { scope: { company: 'acme', branches: null } },
      )
    ).value as Row
  const saved = async () =>
    ((await r.app.adapter!.all("SELECT id FROM stock_location WHERE id LIKE '%probe-%'")) as Row[]).length
  assert.equal((await run('refused')).ok, false)
  assert.equal(await saved(), 0)
  assert.equal((await run('ok')).ok, true)
  assert.equal(await saved(), 3)
})

test('manufacturing consume atomic HTTP: a step refused for its lot or a changed transfer answers as that refusal, not a fault, and keeps nothing; a fault is still thrown (T-16)', async (t) => {
  const r = await boot(t, {
    probe: {
      modules: [probe],
      permissions: {
        manufacturing_atomic_probe: {
          posture: 'internal/headless',
          owner: 'manufacturing_atomic_probe',
          bundles: {},
          functions: {},
          exemptions: {
            'manufacturing_atomic_probe.run': {
              reason: 'internal-route',
              authority: 'test probe of manufacturing atomically',
            },
          },
        },
      },
    },
  })
  const run = (outcome: string) =>
    r.app.fixture.call<Row>(
      'manufacturing_atomic_probe.run',
      { outcome },
      { scope: { company: 'acme', branches: null } },
    )
  const saved = async () =>
    ((await r.app.adapter!.all("SELECT id FROM stock_location WHERE id LIKE '%probe-%'")) as Row[]).length
  const errors = async (outcome: string) => {
    const result = (await run(outcome)).value as Row
    assert.equal(result.ok, false, outcome)
    assert.equal(await saved(), 0, `${outcome} keeps nothing`)
    return result.errors
  }
  // The refusal the caller passed on, as before #2244 (stock.error.lotUnavailable, the reload hint).
  assert.deepEqual(await errors('lot'), [{ field: 'lotId', code: 'stock.error.lotUnavailable' }])
  assert.deepEqual(await errors('conflict'), [
    { field: 'state', message: 'transfer đã thay đổi, hãy tải lại' },
  ])
  // A caller that went on as if nothing happened still answers with the step's refusal.
  assert.deepEqual(await errors('lot-ignored'), [{ field: 'lotId', code: 'stock.error.lotUnavailable' }])
  assert.deepEqual(await errors('conflict-ignored'), [
    { field: 'version', code: 'manufacturing.error.version' },
  ])
  // A fault is not a refusal: caught and passed on or not, it is thrown, and nothing is kept.
  for (const outcome of ['fault', 'fault-ignored']) {
    await assert.rejects(run(outcome), /internal error|a fault in a step/, outcome)
    assert.equal(await saved(), 0, `${outcome} keeps nothing`)
  }
})
