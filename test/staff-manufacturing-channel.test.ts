import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Row } from '@ketvietlab/ketjs'
import { dueWindow } from '../packages/ketsuite/src/modules/manufacturing_staff_channel/channel-routes.ts'
import { boot } from './fixtures/sale/commerce.ts'

// PostgreSQL numbers its placeholders; SQLite takes `?`.
const sql = (text: string) => {
  let n = 0
  return process.env.KET_COMMERCE_PG ? text.replace(/\?/g, () => `$${++n}`) : text
}

type Envelope<T> = { data: T; error: { code: string; fieldErrors: Row; details: Row } | null }

/** One confirmed order of 100 bars: two components, one operation at the cutting table. */
const factory = async (t: Parameters<typeof boot>[0]) => {
  const r = await boot(t)
  await r.save('stock.saveWarehouse', { id: 'wh', name: 'Warehouse', code: 'WH' })
  await r.save('stock.saveLocation', { id: 'production', name: 'Sản xuất', usage: 'production' })
  await r.save('stock.saveLocation', { id: 'count', name: 'Kiểm kê', usage: 'inventory' })
  const variant: Record<string, string> = {}
  for (const [id, name, stock] of [
    ['nl1', 'NL-001', '50'],
    ['nl2', 'NL-002', '20'],
    ['xp', 'XP-01A', null],
  ] as const) {
    await r.save('product.saveRecord', {
      id,
      name,
      type: 'goods',
      defaultCode: name,
      uomId: 'each',
      listPrice: '0',
    })
    await r.save('stock.configureProduct', { templateId: id, isStorable: true, tracking: 'none' })
    variant[id] = String(
      ((await r.call('product.listVariants', { templateId: id })) as unknown as Row[])[0]!.id,
    )
    if (stock)
      await r.save('stock.adjustInventory', {
        id: `seed-${id}`,
        productId: variant[id],
        locationId: 'wh:stock',
        inventoryLocationId: 'count',
        countedQuantity: stock,
        productUomId: 'each',
      })
  }
  await r.save('manufacturing.saveWorkCenter', {
    id: 'cutting',
    code: 'CUT',
    name: 'Cắt bánh',
    capacity: '1',
  })
  await r.save('manufacturing.saveBom', {
    id: 'xp-bom',
    code: 'XP-01',
    productId: variant.xp,
    productQty: '100',
    productUomId: 'each',
    consumption: 'warning',
    operations: [{ id: 'cut', name: 'Cắt bánh', workCenterId: 'cutting', durationExpected: 30 }],
    lines: [
      { id: 'nl1-line', productId: variant.nl1, productQty: '3', productUomId: 'each' },
      { id: 'nl2-line', productId: variant.nl2, productQty: '2', productUomId: 'each' },
    ],
  })
  for (const [id, deadline] of [
    ['mo-1', '2020-01-01T00:00:00.000Z'],
    ['mo-2', null],
  ] as const) {
    await r.save('manufacturing.saveProduction', {
      id,
      name: `HCM/SX/000${id.slice(-1)}`,
      bomId: 'xp-bom',
      productQty: '100',
      productUomId: 'each',
      sourceLocationId: 'wh:stock',
      productionLocationId: 'production',
      destinationLocationId: 'wh:stock',
      scheduledStart: '2026-10-29T01:00:00.000Z',
    })
    // A deadline comes from the sale that asked for the order; the test sets it as that would.
    if (deadline)
      await r.app.adapter!.run(sql('UPDATE manufacturing_production SET deadline = ? WHERE id = ?'), [
        deadline,
        id,
      ])
  }
  await r.save('manufacturing.confirmProduction', { id: 'mo-1', version: 1 })
  const csrf = String(
    (await r.app.client.json<Envelope<{ csrfToken: string }>>('/api/staff/v1/bootstrap')).data.csrfToken,
  )
  const post = async (path: string, key: string, body: Row, ifMatch?: number) => {
    const response = await r.app.client.request(`/api/staff/v1/shop-floor/${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': csrf,
        'idempotency-key': key,
        ...(ifMatch == null ? {} : { 'if-match': `"${ifMatch}"` }),
      },
      body: JSON.stringify(body),
    })
    return { status: response.status, body: (await response.json()) as Envelope<Row> }
  }
  const get = async (path: string) => {
    const response = await r.app.client.get(`/api/staff/v1/shop-floor/${path}`)
    return {
      status: response.status,
      etag: response.headers.get('etag'),
      body: (await response.json()) as Envelope<Row>,
    }
  }
  return { r, variant, post, get }
}

test('staff manufacturing: the list filters by state, source and due window, with product names', async (t) => {
  const { get } = await factory(t)
  const all = await get('orders')
  assert.equal(all.status, 200)
  const items = all.body.data.items as Row[]
  assert.deepEqual(
    items.map((row) => [row.name, row.state, row.source, row.productName]),
    [
      ['HCM/SX/0001', 'confirmed', 'manual', 'XP-01A'],
      ['HCM/SX/0002', 'draft', 'manual', 'XP-01A'],
    ],
  )
  assert.equal(((await get('orders?due=overdue')).body.data.items as Row[]).length, 1)
  assert.equal(((await get('orders?due=none')).body.data.items as Row[])[0]!.name, 'HCM/SX/0002')
  assert.equal(((await get('orders?source=sale')).body.data.items as Row[]).length, 0)
  assert.equal(((await get('orders?state=draft&limit=1')).body.data.items as Row[]).length, 1)
  const paged = await get('orders?limit=1')
  assert.deepEqual([paged.body.data.nextCursor, paged.body.data.total], ['1', 2])
  assert.equal((await get('orders?due=someday')).status, 422)
})

test('staff manufacturing: consume, return, output and complete name the version; a retry replays, a stale one reloads', async (t) => {
  const { get, post, variant } = await factory(t)
  const read = await get('orders/mo-1')
  assert.equal(read.status, 200)
  const order = read.body.data
  assert.equal(read.etag, `"${order.version}"`)
  assert.deepEqual(
    (order.components as Row[]).map((row) => [row.productName, row.need, row.consumed]),
    [
      ['NL-001', '3', '0'],
      ['NL-002', '2', '0'],
    ],
  )
  assert.equal((order.workOrders as Row[]).length, 1)
  // The owner reads costs, as the foreman does.
  assert.equal((order.cost as Row).currency, 'VND')

  const consume = (key: string, consumed: string, expectedVersion: number, confirmOveruse = false) =>
    post('orders/mo-1/consume', key, {
      expectedVersion,
      components: [{ productId: variant.nl1, consumed }],
      ...(confirmOveruse ? { confirmOveruse } : {}),
    })
  const warned = await consume('consume-over-0001', '4', Number(order.version))
  assert.equal(warned.status, 422)
  assert.equal((warned.body.error!.fieldErrors.components as Row).code, 'manufacturing.error.consumeWarning')
  assert.match(String(warned.body.error!.details.message), /NL-001/)

  const used = await consume('consume-ok-00001', '3', Number(order.version))
  assert.equal(used.status, 200)
  const afterUse = used.body.data
  assert.equal((afterUse.components as Row[])[0]!.consumed, '3')
  assert.ok(Number(afterUse.version) > Number(order.version), 'starting the order moved its version')
  // The same key again is the same write, not a conflict, though the version moved.
  const replay = await consume('consume-ok-00001', '3', Number(order.version))
  assert.equal(replay.status, 200)
  assert.equal((replay.body.data.components as Row[])[0]!.consumed, '3')
  // A new write from the old page is told to reload.
  const stale = await consume('consume-stale-01', '3.5', Number(order.version))
  assert.equal(stale.status, 409)
  assert.equal(stale.body.error!.code, 'manufacturing_staff_channel.versionConflict')
  // If-Match must agree with the body.
  const mismatch = await post(
    'orders/mo-1/return',
    'return-mismatch1',
    { expectedVersion: Number(afterUse.version), components: [{ productId: variant.nl1, quantity: '1' }] },
    Number(afterUse.version) + 5,
  )
  assert.equal(mismatch.status, 409)

  const current = Number((await get('orders/mo-1')).body.data.version)
  const returned = await post('orders/mo-1/return', 'return-ok-00001', {
    expectedVersion: current,
    components: [{ productId: variant.nl1, quantity: '0.5' }],
  })
  assert.equal(returned.status, 200)
  assert.deepEqual(
    [
      (returned.body.data.components as Row[])[0]!.consumed,
      (returned.body.data.components as Row[])[0]!.returned,
    ],
    ['2.5', '0.5'],
  )

  const made = await post('orders/mo-1/outputs', 'output-ok-00001', {
    expectedVersion: Number(returned.body.data.version),
    quantity: '100',
  })
  assert.equal(made.status, 200)
  assert.equal(made.body.data.produced, '100')

  const early = await post('orders/mo-1/complete', 'complete-early-1', {
    expectedVersion: Number(made.body.data.version),
    rest: 'close',
  })
  assert.equal(early.status, 422)
  assert.match(String(early.body.error!.details.message), /Cắt bánh/)
  // The cutting runs from the same phone, then the order closes.
  const operation = (made.body.data.workOrders as Row[])[0]!
  const started = await post(`work-orders/${operation.id}/start`, 'start-cut-00001', {
    expectedVersion: operation.version,
  })
  assert.equal(started.status, 200, JSON.stringify(started.body.error))
  const finished = await post(`work-orders/${operation.id}/finish`, 'finish-cut-0001', {
    expectedVersion: started.body.data.version,
    actualMinutes: '25',
  })
  assert.equal(finished.status, 200, JSON.stringify(finished.body.error))
  assert.equal(finished.body.data.state, 'done')
  const done = await post('orders/mo-1/complete', 'complete-ok-0001', {
    expectedVersion: Number((await get('orders/mo-1')).body.data.version),
    rest: 'close',
  })
  assert.equal(done.status, 200, JSON.stringify(done.body.error))
  assert.equal(done.body.data.state, 'done')
  assert.equal((await post('orders/mo-1/complete', 'no-key', { expectedVersion: 1 })).status, 400)
})

test('staff manufacturing: each line of use gives a quantity or pieces, and pieces need a count wrapper', async (t) => {
  const { post, get, variant } = await factory(t)
  const order = (await get('orders/mo-1')).body.data
  const version = Number(order.version)
  const consume = (key: string, components: Row[]) =>
    post('orders/mo-1/consume', key, { expectedVersion: version, components })
  // Neither, or both: the phone is told which rule it broke, before anything is called.
  for (const [key, line] of [
    ['consume-neither-01', { productId: variant.nl1 }],
    ['consume-both-0001', { productId: variant.nl1, consumed: '1', pieces: '4' }],
  ] as const) {
    const refused = await consume(key, [line])
    assert.equal(refused.status, 422)
    assert.equal(
      (refused.body.error!.fieldErrors.components as Row).code,
      'manufacturing_staff_channel.error.consumedOrPieces',
    )
  }
  // Pieces are whole.
  const half = await consume('consume-half-0001', [{ productId: variant.nl1, pieces: '2.5' }])
  assert.equal(half.status, 422)
  assert.equal(
    (half.body.error!.fieldErrors.components as Row).code,
    'manufacturing_staff_channel.error.wholePieces',
  )
  // Without the count wrapper a deployment does not count in pieces: refused, not skipped as zero.
  const plain = await consume('consume-pieces-001', [
    { productId: variant.nl1, pieces: '2' },
    { productId: variant.nl2, consumed: '1' },
  ])
  assert.equal(plain.status, 422)
  assert.equal(
    (plain.body.error!.fieldErrors.components as Row).code,
    'manufacturing.error.consumePiecesUnsupported',
  )
  const after = (await get('orders/mo-1')).body.data
  assert.equal(Number(after.version), version, 'nothing was written')
  // Each line carries every field the contract declares; nothing here is counted in pieces.
  assert.deepEqual(after.components, [
    {
      productId: variant.nl1,
      productName: 'NL-001',
      need: '3',
      consumed: '0',
      returned: '0',
      extra: false,
      pieces: null,
    },
    {
      productId: variant.nl2,
      productName: 'NL-002',
      need: '2',
      consumed: '0',
      returned: '0',
      extra: false,
      pieces: null,
    },
  ])
})

test('staff manufacturing: a worker runs operations without prices and may not touch the order', async (t) => {
  const { r, get } = await factory(t)
  await r.fixture('user.createUser', {
    id: 'binh',
    login: 'binh',
    password: 'correct horse',
    name: 'Trần Văn Bình',
    defaultCompanyId: 'acme',
    superuser: false,
  })
  await r.fixture('user.grantCompany', { id: 'binh:acme', userId: 'binh', companyId: 'acme' })
  await r.fixture('user.saveRole', { id: 'floor-worker', name: 'Công nhân' })
  for (const fnKey of [
    'manufacturing.productionQueue',
    'manufacturing.getProduction',
    'manufacturing.getConsumption',
    'manufacturing.listWorkOrders',
    'manufacturing.getWorkOrder',
    'manufacturing.startWorkOrder',
    'manufacturing.pauseWorkOrder',
    'manufacturing.finishWorkOrder',
  ])
    await r.fixture('user.grantFunction', { id: `floor-worker:${fnKey}`, roleId: 'floor-worker', fnKey })
  await r.fixture('user.assignRole', { id: 'binh:floor-worker', userId: 'binh', roleId: 'floor-worker' })
  await r.app.client.logout()
  await r.app.client.login({ login: 'binh', password: 'correct horse' })
  const csrf = String(
    (await r.app.client.json<Envelope<{ csrfToken: string }>>('/api/staff/v1/bootstrap')).data.csrfToken,
  )
  const send = (path: string, key: string, body: Row) =>
    r.app.client.request(`/api/staff/v1/shop-floor/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-csrf-token': csrf, 'idempotency-key': key },
      body: JSON.stringify(body),
    })

  const order = await get('orders/mo-1')
  assert.equal(order.status, 200)
  assert.equal(order.body.data.cost, null, 'a worker never reads costs')
  assert.equal(Array.isArray(order.body.data.qualityChecks), true)

  const queue = await get('work-orders?state=ready')
  const operation = (queue.body.data.items as Row[])[0]!
  assert.equal(operation.name, 'Cắt bánh')
  const started = await send(`work-orders/${operation.id}/start`, 'start-work-0001', {
    expectedVersion: operation.version,
  })
  assert.equal(started.status, 200)
  const running = ((await started.json()) as Envelope<Row>).data
  assert.equal(running.state, 'in_progress')
  const paused = await send(`work-orders/${operation.id}/pause`, 'pause-work-0001', {
    expectedVersion: running.version,
    minutes: '12',
  })
  assert.equal(paused.status, 200)
  const stale = await send(`work-orders/${operation.id}/finish`, 'finish-work-001', {
    expectedVersion: running.version,
  })
  assert.equal(stale.status, 409)
  assert.ok(
    Array.isArray(
      (
        (await (
          await r.app.client.get(`/api/staff/v1/shop-floor/work-orders?mine=true`)
        ).json()) as Envelope<Row>
      ).data.items,
    ),
  )
  // Consuming is the foreman's.
  const refused = await send('orders/mo-1/consume', 'consume-worker1', {
    expectedVersion: order.body.data.version,
    components: [{ productId: 'x', consumed: '1' }],
  })
  assert.equal(refused.status, 403)
})

test('the due windows read UTC days', () => {
  const now = new Date('2026-11-02T20:00:00.000Z')
  assert.equal(dueWindow(null, now), 'none')
  assert.equal(dueWindow('2026-11-01T23:59:00.000Z', now), 'overdue')
  assert.equal(dueWindow('2026-11-02T00:00:00.000Z', now), 'today')
  assert.equal(dueWindow('2026-11-08T23:00:00.000Z', now), 'week')
  assert.equal(dueWindow('2026-11-09T00:00:00.000Z', now), 'later')
})
