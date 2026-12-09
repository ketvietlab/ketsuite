import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { Row } from '@ketvietlab/ketjs'
import { setup } from './fixtures/sale/commerce.ts'

/**
 * K61: a storable product with `opening` units in the warehouse's stock. A storekeeper and a seller
 * without stock rights work in it.
 */
async function seed(t: TestContext, opening = '0', options: { worker?: boolean } = {}) {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2030-01-31T05:00:00.000Z') })
  const r = await setup(t, options)
  await r.save('stock.configureProduct', { templateId: 'goods', isStorable: true, tracking: 'none' })
  await r.save('stock.saveLocation', { id: 'count', name: 'Count', usage: 'inventory' })
  if (Number(opening))
    await r.save('stock.adjustInventory', {
      id: 'opening',
      productId: r.productId,
      locationId: 'wh:stock',
      inventoryLocationId: 'count',
      countedQuantity: opening,
      productUomId: 'each',
    })
  await r.app.fixture.call('user.syncRoleTemplates', {}, { actor: 'system:role-templates' })
  await r.fixture('user.saveRole', { id: 'sales-only', name: 'Sales only' })
  for (const fnKey of ['sale.listOrders', 'sale.getOrder'])
    await r.fixture('user.grantFunction', { id: `sales-only:${fnKey}`, roleId: 'sales-only', fnKey })
  const users: Record<string, ReturnType<typeof r.app.client.anonymous>> = {}
  for (const [id, roleId] of [
    ['keeper', 'commerce.warehouse-operator'],
    ['seller', 'sales-only'],
  ] as const) {
    await r.fixture('user.createUser', {
      id,
      login: id,
      password: 'test-password',
      name: id,
      defaultCompanyId: 'acme',
    })
    await r.fixture('user.grantCompany', { id: `${id}-company`, userId: id, companyId: 'acme' })
    await r.fixture('user.assignRole', { id: `${id}-role`, userId: id, roleId })
    users[id] = r.app.client.anonymous()
    await users[id]!.login({ login: id, password: 'test-password' })
  }
  const as = async (user: string, fn: string, body: Row) => {
    const response = await users[user]!.request(`/_ket/fn/${fn}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (response.status !== 200) return { status: response.status } as Row
    const answer = (await response.json()) as Row
    return (answer.value ?? answer) as Row
  }
  /** A transfer of `quantity` goods; `confirm` null leaves it a draft. */
  const transfer = async (
    id: string,
    input: Row = {},
    quantity = '5',
    confirm: Row | null = { reserve: true },
    origin?: string,
  ) => {
    const { pickingTypeId = 'wh:outgoing', ...rest } = input
    await r.save('stock.createPicking', { id, name: id, pickingTypeId, ...rest })
    await r.save('stock.addMove', {
      id: `${id}-move`,
      pickingId: id,
      name: 'Goods',
      productId: r.productId,
      productUomId: 'each',
      productUomQty: quantity,
      ...(origin ? { origin } : {}),
    })
    return confirm ? r.save('stock.confirmPicking', { id, ...confirm }) : { ok: true, id }
  }
  const picking = async (id: string) => (await r.call('stock.getPicking', { id })) as Row
  const held = async (id: string) =>
    ((await picking(id)).moves as Row[]).reduce((sum, move) => sum + Number(move.quantity), 0)
  const allocation = async (id: string) => (await r.call('stock.getReceiptAllocation', { id })) as Row
  const candidates = async (id: string) =>
    ((await allocation(id)).candidates as Row[]).map((row) => [row.name, row.allowance, row.allocated])
  const key = (result: Row) => ((result.errors as Row[] | undefined)?.[0] as Row | undefined)?.messageKey
  /** Receives `quantity` of a receipt and validates it. */
  const receive = async (id: string, quantity: string, backorder = false) => {
    await r.save('stock.saveMoveLine', { id: `${id}-line`, moveId: `${id}-move`, quantity })
    const done = await r.call('stock.completePicking', { id, createBackorder: backorder })
    assert.equal(done.ok, true, JSON.stringify(done))
    return done
  }
  return { ...r, as, transfer, picking, held, allocation, candidates, key, receive }
}

test('K61 a receipt lists the operations waiting for what it brings, priority first, and names their source document', async (t) => {
  const r = await seed(t, '2')
  await r.save('stock.saveWarehouse', {
    id: 'wh',
    name: 'Warehouse',
    code: 'WH',
    reservationMethod: 'manual',
  })
  // A sales channel's package (as `sale_channel` names it) and a delivery made by hand, both short.
  await r.transfer(
    'package',
    { name: 'Outbound PCK-1001 · package-1', scheduledDate: '2030-02-03T03:00:00.000Z' },
    '4',
    {},
    'Sales Channel PCK-1001',
  )
  await r.transfer('later', { scheduledDate: '2030-02-05T03:00:00.000Z' }, '3', {})
  await r.transfer('urgent', { scheduledDate: '2030-02-09T03:00:00.000Z', priority: true }, '1', {})
  // One already held in full and a cancelled one wait for nothing; a draft, as a sales channel keeps an
  // order's delivery until the warehouse's milestone, waits for its goods too.
  await r.transfer('full', {}, '2', {})
  assert.equal((await r.call('stock.assignPicking', { id: 'full' })).ok, true)
  assert.equal(await r.held('full'), 2)
  await r.transfer('draft', {}, '2', null)
  await r.transfer('gone', {}, '2', {})
  assert.equal((await r.call('stock.cancelPicking', { id: 'gone', reason: 'Not needed' })).ok, true)
  // A receipt of another warehouse's stock reaches none of them.
  await r.save('stock.saveWarehouse', { id: 'side', name: 'Side', code: 'SD' })

  await r.transfer('in', { pickingTypeId: 'wh:incoming' }, '6', {})
  await r.transfer('side-in', { pickingTypeId: 'side:incoming' }, '6', {})
  const answer = await r.allocation('in')
  assert.equal(answer.open, true)
  assert.deepEqual(
    (answer.brings as Row[]).map((row) => [row.productCode, row.quantity]),
    [['GOODS', '6']],
  )
  assert.deepEqual(
    (answer.candidates as Row[]).map((row) => [
      row.name,
      row.origins,
      row.demand,
      row.reserved,
      row.allowance,
    ]),
    [
      ['urgent', [], '1', '0', '1'],
      ['draft', [], '2', '0', '2'],
      ['Outbound PCK-1001 · package-1', ['Sales Channel PCK-1001'], '4', '0', '4'],
      ['later', [], '3', '0', '3'],
    ],
  )
  assert.deepEqual((await r.allocation('side-in')).candidates, [])
  // A draft receipt allocates too; a delivery does not.
  await r.transfer('draft-in', { pickingTypeId: 'wh:incoming' }, '1', null)
  assert.equal((await r.allocation('draft-in')).open, true)
  assert.equal((await r.allocation('later')).open, false)
  assert.equal(
    r.key(await r.call('stock.allocateReceipt', { id: 'later', allocations: [] })),
    'stock.error.allocationReceipt',
  )
})

test('K61 allocating keeps to what each operation lacks, what the receipt brings, the company and the right to operate', async (t) => {
  const r = await seed(t)
  await r.transfer('a', { scheduledDate: '2030-02-02T03:00:00.000Z' }, '4', {})
  await r.transfer('b', { scheduledDate: '2030-02-03T03:00:00.000Z' }, '3', {})
  await r.transfer('in', { pickingTypeId: 'wh:incoming' }, '5', {})
  const product = r.productId
  const allocate = (id: string, entries: Array<[string, string]>, user?: string) => {
    const body = {
      id,
      allocations: entries.map(([pickingId, quantity]) => ({ pickingId, productId: product, quantity })),
    }
    return user ? r.as(user, 'stock.allocateReceipt', body) : r.call('stock.allocateReceipt', body)
  }

  assert.equal(r.key(await allocate('in', [['a', '5']])), 'stock.error.allocationOverDemand')
  assert.deepEqual(((await allocate('in', [['a', '5']])).errors as Row[])[0]!.params, { picking: 'a' })
  assert.equal(
    r.key(
      await allocate('in', [
        ['a', '4'],
        ['b', '3'],
      ]),
    ),
    'stock.error.allocationOverReceipt',
  )
  assert.equal(r.key(await allocate('in', [['a', '-1']])), 'stock.error.allocationInvalid')
  assert.equal(r.key(await allocate('in', [['a', 'two']])), 'stock.error.allocationInvalid')
  assert.equal(
    r.key(
      await allocate('in', [
        ['a', '1'],
        ['a', '1'],
      ]),
    ),
    'stock.error.allocationTarget',
  )
  // Another company's delivery is not this receipt's to give to, even under the same id.
  await r.fixture('stock.saveWarehouse', { id: 'owh', name: 'Other', code: 'OW' }, 'other')
  await r.fixture(
    'stock.createPicking',
    { id: 'foreign', name: 'foreign', pickingTypeId: 'owh:outgoing' },
    'other',
  )
  assert.equal(r.key(await allocate('in', [['foreign', '1']])), 'stock.error.allocationTarget')
  // A refusal saves nothing.
  assert.deepEqual(await r.candidates('in'), [
    ['a', '4', null],
    ['b', '3', null],
  ])

  // A seller may neither read nor write it; the storekeeper may both.
  assert.equal((await r.as('seller', 'stock.getReceiptAllocation', { id: 'in' })).status, 403)
  assert.equal((await allocate('in', [['a', '1']], 'seller')).status, 403)
  assert.equal(
    (
      await allocate(
        'in',
        [
          ['a', '3'],
          ['b', '2'],
        ],
        'keeper',
      )
    ).ok,
    true,
  )
  assert.deepEqual(await r.candidates('in'), [
    ['a', '4', '3'],
    ['b', '3', '2'],
  ])
  // Saving again replaces the whole allocation; blank or nought allocates nothing.
  assert.equal(
    (
      await allocate(
        'in',
        [
          ['a', '2'],
          ['b', ''],
        ],
        'keeper',
      )
    ).ok,
    true,
  )
  assert.deepEqual(await r.candidates('in'), [
    ['a', '4', '2'],
    ['b', '3', null],
  ])

  // A second receipt sees what the first still holds open for each operation: it cannot assign the same
  // shortfall twice.
  await r.transfer('in-2', { pickingTypeId: 'wh:incoming' }, '9', {})
  assert.deepEqual(await r.candidates('in-2'), [
    ['a', '2', null],
    ['b', '3', null],
  ])
  assert.equal(r.key(await allocate('in-2', [['a', '3']])), 'stock.error.allocationOverDemand')
  assert.equal(
    (
      await allocate('in-2', [
        ['a', '2'],
        ['b', '3'],
      ])
    ).ok,
    true,
  )
  // Once the first receipt is cancelled what it held open is free again.
  assert.equal((await r.call('stock.cancelPicking', { id: 'in', reason: 'Supplier late' })).ok, true)
  assert.deepEqual(await r.candidates('in-2'), [
    ['a', '4', '2'],
    ['b', '3', '3'],
  ])
})

test('K61 completing a receipt holds what it allocated first, before the queue, even by hand, and carries the rest to its backorder', async (t) => {
  const r = await seed(t, '0', { worker: true })
  // The warehouse reserves on its own: without an allocation the priority transfer would take all.
  assert.equal(
    (
      await r.save('stock.saveWarehouse', {
        id: 'wh',
        name: 'Warehouse',
        code: 'WH',
        reservationMethod: 'at_confirm',
      })
    ).ok,
    true,
  )
  await r.transfer('urgent', { scheduledDate: '2030-02-01T03:00:00.000Z', priority: true }, '4')
  await r.transfer('package', { scheduledDate: '2030-02-04T03:00:00.000Z' }, '3', {}, 'Sales Channel PCK-7')
  await r.transfer('paused', { scheduledDate: '2030-02-05T03:00:00.000Z' }, '2')
  assert.equal((await r.call('stock.unreservePicking', { id: 'paused' })).ok, true)
  await r.transfer('in', { pickingTypeId: 'wh:incoming' }, '6', {})
  const product = r.productId
  assert.equal(
    (
      await r.call('stock.allocateReceipt', {
        id: 'in',
        allocations: [
          { pickingId: 'package', productId: product, quantity: '3' },
          { pickingId: 'paused', productId: product, quantity: '2' },
        ],
      })
    ).ok,
    true,
  )
  // Four of the six arrive: the package takes its three inside the receipt's own transaction; the
  // transfer a person gave back takes nothing; the queue then gives the priority transfer the one left.
  await r.receive('in', '4', true)
  assert.deepEqual([await r.held('package'), await r.held('paused'), await r.held('urgent')], [3, 0, 0])
  assert.equal((await r.picking('package')).state, 'assigned')
  await r.app.drainJobs()
  assert.deepEqual([await r.held('package'), await r.held('paused'), await r.held('urgent')], [3, 0, 1])
  const done = await r.allocation('in')
  assert.equal(done.open, false)
  assert.deepEqual(
    (done.given as Row[]).map((row) => [row.name, row.quantity, row.delivered]),
    [
      ['package', '3', '3'],
      ['paused', '2', '0'],
    ],
  )
  // What did not arrive waits on the backorder, still allocated.
  const backorder = String(
    ((await r.call('stock.listPickings', {})) as unknown as Row[]).find(
      (row) => String(row.backorderId) === 'in',
    )!.id,
  )
  assert.deepEqual(await r.candidates(backorder), [
    ['urgent', '3', null],
    ['paused', '2', '1'],
  ])

  // A manual warehouse holds allocated goods too, though nothing else reserves on its own.
  assert.equal(
    (
      await r.save('stock.saveWarehouse', {
        id: 'wh',
        name: 'Warehouse',
        code: 'WH',
        reservationMethod: 'manual',
      })
    ).ok,
    true,
  )
  await r.transfer('by-hand', { scheduledDate: '2030-02-06T03:00:00.000Z' }, '2', {})
  // A draft operation allocated to is confirmed when the receipt completes, holding what it was given.
  await r.transfer('draft-out', { scheduledDate: '2030-02-07T03:00:00.000Z' }, '3', null)
  await r.transfer('in-3', { pickingTypeId: 'wh:incoming' }, '3', {})
  assert.equal(
    (
      await r.call('stock.allocateReceipt', {
        id: 'in-3',
        allocations: [
          { pickingId: 'by-hand', productId: product, quantity: '1' },
          { pickingId: 'draft-out', productId: product, quantity: '1' },
        ],
      })
    ).ok,
    true,
  )
  assert.equal((await r.picking('draft-out')).state, 'draft')
  await r.receive('in-3', '3')
  await r.app.drainJobs()
  assert.deepEqual([await r.held('by-hand'), await r.held('draft-out')], [1, 1])
  assert.notEqual((await r.picking('draft-out')).state, 'draft')
})

test('K61 two receipts completing for one operation never hold the same goods twice', async (t) => {
  const r = await seed(t)
  await r.transfer('out', {}, '3', {})
  for (const id of ['in-a', 'in-b']) {
    await r.transfer(id, { pickingTypeId: 'wh:incoming' }, '3', {})
  }
  const product = r.productId
  assert.equal(
    (
      await r.call('stock.allocateReceipt', {
        id: 'in-a',
        allocations: [{ pickingId: 'out', productId: product, quantity: '2' }],
      })
    ).ok,
    true,
  )
  assert.equal(
    (
      await r.call('stock.allocateReceipt', {
        id: 'in-b',
        allocations: [{ pickingId: 'out', productId: product, quantity: '1' }],
      })
    ).ok,
    true,
  )
  await Promise.all(
    ['in-a', 'in-b'].map(async (id) => {
      await r.save('stock.saveMoveLine', { id: `${id}-line`, moveId: `${id}-move`, quantity: '3' })
    }),
  )
  const results = await Promise.all(
    ['in-a', 'in-b'].map((id) => r.call('stock.completePicking', { id, createBackorder: false })),
  )
  assert.ok(
    results.every((row) => row.ok === true),
    JSON.stringify(results),
  )
  // Two plus one, never more than the delivery asks; the quant holds exactly that much.
  assert.equal(await r.held('out'), 3)
  const quants = (await r.call('stock.listQuants', {
    productId: product,
    locationId: 'wh:stock',
  })) as unknown as Row[]
  assert.deepEqual(
    quants.map((row) => [Number(row.quantity), Number(row.reservedQuantity)]),
    [[6, 3]],
  )
})

test('K61 two receipts saving at once for one operation never give it more than it lacks', async (t) => {
  const r = await seed(t)
  await r.transfer('out', {}, '3', {})
  for (const id of ['in-a', 'in-b']) await r.transfer(id, { pickingTypeId: 'wh:incoming' }, '3', {})
  const product = r.productId
  const results = await Promise.all(
    ['in-a', 'in-b'].map((id) =>
      r.call('stock.allocateReceipt', {
        id,
        allocations: [{ pickingId: 'out', productId: product, quantity: '3' }],
      }),
    ),
  )
  // The first save takes the whole shortfall; the second sees it and is refused, saving nothing. SQLite
  // runs one write at a time; KET_COMMERCE_PG is where the two saves overlap.
  assert.deepEqual(results.map((row) => row.ok === true).sort(), [false, true], JSON.stringify(results))
  assert.equal(r.key(results.find((row) => row.ok !== true)!), 'stock.error.allocationOverDemand')
  const given = await Promise.all(
    ['in-a', 'in-b'].map(async (id) =>
      ((await r.allocation(id)).candidates as Row[]).reduce(
        (sum, row) => sum + Number(row.allocated ?? 0),
        0,
      ),
    ),
  )
  assert.deepEqual(given.sort(), [0, 3])
})
