import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { Row } from '@ketvietlab/ketjs'
import { seed } from './fixtures/stock/delivery.ts'

/**
 * #2338 (B6 of #1963): a parcel lost or damaged after the driver advanced its COD. The claim records what
 * happened; only the carrier accepting posts (T-12): the goods' cost moves to 1381, the carrier owes the agreed
 * amount on 1388 (811 or 711 for the difference) and the advance on 3388 offsets it. The customer's debt on 131
 * never moves. The parcel cannot be delivered, failed, returned, partly delivered or given another way to collect
 * while the claim is open, so nothing refunds the advance or marks the parcel delivered behind it.
 */
async function setup(t: TestContext, mode = 'advance', handOver = true, cost?: string) {
  const r = await seed(t, cost ? { cost } : {})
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
  await r.save('stock.createShipment', { id: 'parcel', pickingId: 'order:delivery' })
  await r.save('stock.changeShipmentCodMode', {
    id: 'parcel',
    expectedRevision: (await r.shipment()).revision,
    codMode: mode,
    fundId: fund.id,
  })
  await r.save('stock.saveShipment', {
    id: 'parcel',
    recipientName: 'Claim recipient',
    recipientPhone: '0987654321',
    recipientStreet: '7 Claim Street',
  })
  await r.save('stock.bookShipment', { id: 'parcel', weight: '1' })
  await r.reserve()
  if (handOver) await r.save('stock.handOverShipment', { id: 'parcel' })
  const balance = async (accountId: string) =>
    (await r.app.adapter!.all('SELECT "accountId", balance FROM account_move_line'))
      .filter((row) => row.accountId === accountId)
      .reduce((sum, row) => sum + Number(row.balance), 0)
  const books = async () => ({
    moves: await r.app.adapter!.all('SELECT * FROM account_move ORDER BY id'),
    lines: await r.app.adapter!.all('SELECT * FROM account_move_line ORDER BY id'),
    collections: await r.app.adapter!.all('SELECT * FROM sale_collection ORDER BY id'),
  })
  const claims = async () =>
    (await r.app.adapter!.all('SELECT * FROM stock_shipment_claim ORDER BY id')).map((row) => ({ ...row }))
  const open = (input: Row = {}) =>
    r.call('stock.openShipmentClaim', {
      id: 'parcel',
      requestId: 'lost-1',
      kind: 'lost',
      description: 'The carrier lost the parcel at its hub.',
      liability: 'carrier',
      claimAmount: '300000',
      ...input,
    })
  /** The claim open on the parcel, or the newest one once none is. */
  const claim = async () => {
    const parcel = await r.shipment()
    const all = parcel.claims as Row[]
    return all.find((row) => row.id === parcel.claimId) ?? all[0]!
  }
  const move = async (to: string, input: Row = {}) =>
    r.call('stock.moveShipmentClaim', {
      id: (await claim()).id,
      expectedRevision: (await claim()).revision,
      to,
      ...input,
    })
  /** The stock accounts, with the claim accounts or without them, and posting on or off. */
  const stockBooks = (values: Row = {}) =>
    r.save('stock.saveAccountingSetting', {
      journalId: 'kho',
      valuationAccountId: '156',
      supplierAccountId: '151',
      productionAccountId: '1541',
      cogsAccountId: '632',
      gainAccountId: '711',
      lossAccountId: '811',
      ...values,
    })
  const claimBooks = async () => {
    for (const [id, accountType, reconcile] of [
      ['1381', 'asset_current', false],
      ['13881', 'asset_receivable', true],
    ] as const)
      await r.save('account.saveAccount', { id, code: id, name: id, accountType, reconcile })
    await stockBooks({
      claimClearingAccountId: '1381',
      claimReceivableAccountId: '13881',
      claimLossAccountId: '811',
      claimGainAccountId: '711',
    })
  }
  const carrierPartner = async () =>
    (await r.app.adapter!.all(`SELECT "partnerId" FROM stock_carrier WHERE id = 'ghn'`))[0]!.partnerId
  return {
    ...r,
    fund,
    balance,
    books,
    claims,
    open,
    claim,
    move,
    stockBooks,
    claimBooks,
    carrierPartner,
  }
}
const key = (row: Row) => (row.errors as Row[] | undefined)?.[0]?.messageKey

test('claim: a lost advanced parcel keeps 3388 and 131 open and refuses every custody step', async (t) => {
  const r = await setup(t)
  assert.equal(await r.balance('cash'), 300000)
  assert.equal(await r.balance('advance'), -300000)
  const before = await r.books()
  const parcel = await r.shipment()
  r.done(await r.open({ expectedRevision: parcel.revision }))
  const opened = await r.claim()
  assert.equal(opened.state, 'open')
  assert.equal(opened.advanceAmount, '300000')
  assert.equal(opened.advanceEntryId, parcel.advanceEntryId)
  assert.equal(opened.handlerId, 'owner')
  assert.equal(opened.handlerName, 'Owner')
  const claimed = await r.shipment()
  assert.equal(claimed.claimId, opened.id)
  assert.equal(claimed.state, 'shipping', 'a claim does not move the parcel')
  assert.equal(claimed.revision, Number(parcel.revision) + 1)
  assert.deepEqual(await r.books(), before, 'opening a claim posts nothing')

  // Nothing marks the parcel delivered, refunds the advance or changes how it collects behind the claim.
  assert.equal(key(await r.call('stock.deliverShipment', { id: 'parcel' })), 'stock.error.shipmentClaimed')
  assert.equal(
    key(await r.call('stock.failShipment', { id: 'parcel', reason: 'Lost' })),
    'stock.error.shipmentClaimed',
  )
  assert.equal(
    key(
      await r.call('stock.partialDelivery', {
        id: 'parcel',
        expectedRevision: claimed.revision,
        amount: '100000',
        reason: 'Part',
        lines: [{ moveId: 'x', quantity: '1' }],
      }),
    ),
    'sale.collection.error.claimOpen',
  )
  assert.equal(
    key(
      await r.call('stock.changeShipmentCodMode', {
        id: 'parcel',
        expectedRevision: claimed.revision,
        codMode: 'carrier',
        fundId: r.fund.id,
      }),
    ),
    'sale.collection.error.claimOpen',
  )
  assert.equal(key(await r.open({ requestId: 'lost-2' })), 'stock.error.claimOpen')
  assert.deepEqual(await r.books(), before)

  // Sent to the carrier: still nothing posts.
  assert.equal(key(await r.move('submitted')), 'stock.error.claimRequired')
  r.done(await r.move('submitted', { carrierReference: 'GHN-CLAIM-1' }))
  assert.deepEqual(await r.books(), before)
  assert.equal(key(await r.move('accepted', { agreedAmount: '300001' })), 'stock.error.claimAgreed')
  // Accepting posts, so without the claim accounts it refuses and writes nothing, claim and books alike.
  const submitted = await r.claims()
  assert.deepEqual(r.refusal(await r.move('accepted', { agreedAmount: '250000' })), [
    'claimClearingAccountId',
    'stock.error.claimAccounting',
  ])
  assert.deepEqual(await r.claims(), submitted)
  assert.deepEqual(await r.books(), before)
  await r.claimBooks()
  await r.app.adapter!.run(`UPDATE account_account SET active = false WHERE id = '13881'`)
  assert.deepEqual(r.refusal(await r.move('accepted', { agreedAmount: '250000' })), [
    'claimReceivableAccountId',
    'stock.error.claimAccounting',
  ])
  assert.deepEqual(await r.claims(), submitted)
  assert.deepEqual(await r.books(), before)
  await r.app.adapter!.run(`UPDATE account_account SET active = true WHERE id = '13881'`)

  r.done(await r.move('accepted', { agreedAmount: '250000', note: 'Carrier pays its cap' }))
  const accepted = await r.claim()
  assert.equal(accepted.state, 'accepted')
  assert.equal(accepted.agreedAmount, '250000')
  assert.equal(accepted.liability, 'carrier')
  assert.equal(accepted.compensationEntryId, `${accepted.id}:compensation`)
  assert.equal(accepted.offsetEntryId, `${accepted.id}:offset`)
  assert.equal((await r.shipment()).claimId, accepted.id, 'an accepted claim keeps the parcel')
  assert.equal(key(await r.move('withdrawn', { note: 'Found' })), 'stock.error.claimState')
  assert.equal(key(await r.call('stock.deliverShipment', { id: 'parcel' })), 'stock.error.shipmentClaimed')
  // The order was never delivered: the customer's debt and its collections do not move.
  assert.equal(await r.balance('131'), 0)
  assert.deepEqual((await r.books()).collections, before.collections)
  assert.deepEqual(
    (accepted.history as Row[]).map((row) => row.action),
    ['open', 'submitted', 'accepted'],
  )
})

for (const [label, agreed, loss, gain] of [
  ['below', 200000, 40000, 0],
  ['at', 240000, 0, 0],
  ['above', 280000, 0, 40000],
] as const)
  test(`claim: accepting ${label} the goods' cost posts the compensation and offsets the advance once`, async (t) => {
    // Two units at 120 000 đ: stock credited 156 and debited 632 with 240 000 đ when the parcel was handed over.
    const r = await setup(t, 'advance', true, '120000')
    await r.claimBooks()
    assert.equal(await r.balance('632'), 240000)
    assert.equal(await r.balance('advance'), -300000)
    r.done(await r.open())
    r.done(await r.move('submitted', { carrierReference: 'GHN-CLAIM-1' }))
    const before = await r.books()
    // 711 and 811 also hold the opening count's surplus here, so only what the claim adds is compared.
    const [loss0, gain0] = [await r.balance('811'), await r.balance('711')]
    r.done(await r.move('accepted', { agreedAmount: String(agreed) }))
    const accepted = await r.claim()
    const carrier = await r.carrierPartner()
    assert.equal(accepted.costAmount, '240000')
    // (a) The cost leaves 632 for 1381; the carrier owes what it agreed; 811 or 711 takes the difference.
    assert.deepEqual(await r.entry(accepted.compensationEntryId), [
      ['1381', 240000, 0, null],
      ['632', 0, 240000, null],
      ['13881', Math.min(agreed, 240000), 0, carrier],
      ['1381', 0, Math.min(agreed, 240000), null],
      ...(gain
        ? [
            ['13881', gain, 0, carrier],
            ['711', 0, gain, null],
          ]
        : []),
      ...(loss
        ? [
            ['811', loss, 0, null],
            ['1381', 0, loss, null],
          ]
        : []),
    ])
    // (b) The driver's advance offsets the compensation by the smaller of the two.
    assert.deepEqual(await r.entry(accepted.offsetEntryId), [
      ['advance', agreed, 0, carrier],
      ['13881', 0, agreed, carrier],
    ])
    for (const id of [accepted.compensationEntryId, accepted.offsetEntryId])
      assert.deepEqual((await r.entryHead(id))!.slice(0, 3), ['kho', '2030-01-31', 'posted'])
    assert.equal(await r.balance('1381'), 0)
    assert.equal(await r.balance('13881'), 0)
    assert.equal(
      await r.balance('advance'),
      -(300000 - agreed),
      'what is left of 3388 waits for the statement',
    )
    assert.equal(await r.balance('632'), 0)
    assert.equal((await r.balance('811')) - loss0, loss)
    assert.equal(gain0 - (await r.balance('711')), gain)
    assert.equal(await r.balance('131'), 0)
    assert.deepEqual((await r.books()).collections, before.collections)
    // A retry posts nothing more, and the parcel no longer waits for Accounting.
    const posted = await r.books()
    const again = await r.move('accepted', { agreedAmount: String(agreed) })
    assert.equal(again.duplicate, true)
    assert.deepEqual(await r.books(), posted)
    assert.equal((await r.claim()).revision, accepted.revision)
    const entry = (await r.claim()).compensationEntry as Row
    assert.equal(entry.id, accepted.compensationEntryId)
    assert.match(String(entry.name), /^KHO\/2030\//, 'the page links the entry by its journal number')
  })

test('claim: a delivery stock did not post credits 156, and a carrier holding the cash leaves 1388 to collect', async (t) => {
  const r = await setup(t, 'carrier', false, '120000')
  // Posting was off when the parcel left: the cost stayed on 156 with no entry.
  await r.stockBooks({ journalId: '' })
  await r.save('stock.handOverShipment', { id: 'parcel' })
  assert.equal(await r.balance('632'), 0)
  r.done(await r.open())
  r.done(await r.move('submitted', { carrierReference: 'GHN-CLAIM-2' }))
  // A claim accepted before acceptance posted settles on the next accept, once.
  const legacy = await r.claim()
  await r.app.adapter!.run(
    `UPDATE stock_shipment_claim SET state = 'accepted', "agreedAmount" = '200000', liability = 'carrier' WHERE id = ?`,
    [legacy.id],
  )
  const before = await r.books()
  assert.equal(
    key(await r.move('accepted', { agreedAmount: '200000' })),
    'stock.error.claimAccounting',
    'posting off refuses too',
  )
  assert.deepEqual(await r.books(), before)
  await r.claimBooks()
  r.done(await r.move('accepted', { agreedAmount: '200000' }))
  const settled = await r.claim()
  const carrier = await r.carrierPartner()
  assert.deepEqual(await r.entry(settled.compensationEntryId), [
    ['1381', 240000, 0, null],
    ['156', 0, 240000, null],
    ['13881', 200000, 0, carrier],
    ['1381', 0, 200000, null],
    ['811', 40000, 0, null],
    ['1381', 0, 40000, null],
  ])
  assert.equal(settled.offsetEntryId, null, 'no advance, nothing to offset')
  assert.equal(await r.balance('13881'), 200000, 'the carrier still owes the compensation')
  assert.equal(await r.balance('1381'), 0)
  assert.deepEqual(
    (settled.history as Row[]).map((row) => row.action),
    ['open', 'submitted', 'compensate'],
  )
  const posted = await r.books()
  assert.equal((await r.move('accepted', { agreedAmount: '200000' })).duplicate, true)
  assert.deepEqual(await r.books(), posted)
})

test('claim: withdrawing frees the parcel and delivery then clears 3388 once', async (t) => {
  const r = await setup(t)
  r.done(await r.open({ kind: 'damaged', liability: 'undetermined' }))
  assert.equal(key(await r.move('withdrawn')), 'stock.error.claimRequired')
  r.done(await r.move('withdrawn', { note: 'The parcel turned up intact' }))
  const withdrawn = await r.claim()
  assert.equal(withdrawn.state, 'withdrawn')
  assert.equal(withdrawn.openShipmentId, null)
  assert.equal((await r.shipment()).claimId, null)
  assert.equal((await r.move('withdrawn', { note: 'again' })).duplicate, true)
  r.done(await r.call('stock.deliverShipment', { id: 'parcel' }))
  assert.equal(await r.balance('advance'), 0)
  assert.equal(await r.balance('131'), -300000)
  assert.equal(await r.balance('cash'), 300000)
  // A later claim on the same parcel is refused: it is delivered.
  assert.equal(key(await r.open({ requestId: 'late' })), 'stock.error.claimShipment')
})

test('claim: a rejected damaged claim frees the parcel and its return refunds 3388 once', async (t) => {
  // The carrier answers for nothing, so the parcel goes back the ordinary way; only an accepted claim waits for Accounting.
  const r = await setup(t)
  r.done(await r.open({ kind: 'damaged', liability: 'undetermined' }))
  r.done(await r.move('submitted', { carrierReference: 'GHN-CLAIM-2' }))
  assert.equal(key(await r.move('rejected')), 'stock.error.claimRequired')
  const before = await r.books()
  r.done(await r.move('rejected', { note: 'Carrier says the goods were packed badly' }))
  const rejected = await r.claim()
  assert.equal(rejected.state, 'rejected')
  assert.equal(rejected.openShipmentId, null)
  assert.equal((await r.shipment()).claimId, null)
  assert.deepEqual(await r.books(), before, 'the rejection posts nothing')
  assert.equal((await r.move('rejected', { note: 'again' })).duplicate, true)
  assert.equal(key(await r.move('withdrawn', { note: 'Found' })), 'stock.error.claimState')
  r.done(await r.call('stock.failShipment', { id: 'parcel', reason: 'Damaged, coming back' }))
  r.done(await r.call('stock.returnShipment', { id: 'parcel' }))
  assert.equal(await r.balance('advance'), 0)
  assert.equal(await r.balance('cash'), 0)
  assert.equal(await r.balance('131'), 0)
  const settled = await r.books()
  await r.call('stock.returnShipment', { id: 'parcel' })
  assert.deepEqual(await r.books(), settled, 'returning again settles nothing twice')
  assert.equal(
    (settled.moves as Row[]).length,
    (before.moves as Row[]).length + 1,
    'one refund entry for the advance',
  )
})

test('claim: a bank transfer never rewrites the COD of a parcel under claim', async (t) => {
  const r = await setup(t, 'carrier')
  await r.save('account.saveAccount', { id: 'bank', code: 'bank', name: 'Bank', accountType: 'asset_cash' })
  await r.save('account.saveJournal', {
    id: 'bank',
    name: 'Bank',
    code: 'BNK',
    type: 'bank',
    defaultAccountId: 'bank',
  })
  await r.save('account.saveBankAccount', {
    id: 'bank',
    name: 'Bank',
    journalId: 'bank',
    liquidityAccountId: 'bank',
    clearingAccountId: 'transit',
    suspenseAccountId: 'staff-cash',
    currency: 'VND',
  })
  const transfer = (input: Row) =>
    r.call('sale.collectOrderPayment', {
      orderId: 'order',
      fundId: r.fund.id,
      method: 'bank',
      bankAccountId: 'bank',
      ...input,
    })
  r.done(await transfer({ id: 'part', bankShipmentId: 'parcel', amount: '100000' }))
  assert.equal((await r.shipment()).cod, '200000')
  r.done(await r.open())
  const frozen = await r.shipment()
  const before = await r.books()
  // Naming the parcel, or the order's only open parcel picked for it: both refused, nothing written.
  assert.equal(
    key(await transfer({ id: 'named', bankShipmentId: 'parcel', amount: '50000' })),
    'sale.collection.error.claimOpen',
  )
  assert.equal(key(await transfer({ id: 'picked', amount: '50000' })), 'sale.collection.error.claimOpen')
  // Withdrawing the earlier transfer would give its COD back to the parcel: refused too.
  assert.equal(
    key(await r.call('sale.withdrawCollection', { id: 'part', expectedRevision: 0, reason: 'Undo' })),
    'sale.collection.error.claimOpen',
  )
  const after = await r.shipment()
  assert.equal(after.cod, frozen.cod)
  assert.equal(after.codFee, frozen.codFee)
  assert.equal(after.revision, frozen.revision)
  assert.deepEqual(await r.books(), before)
})

test('claim: a booked parcel still in the warehouse opens no claim', async (t) => {
  // Nothing is lost on the road yet: the warehouse still holds the goods.
  const r = await setup(t, 'advance', false)
  assert.equal(key(await r.open({ requestId: 'early' })), 'stock.error.claimShipment')
  assert.deepEqual(await r.claims(), [])
})

test('claim: a parcel the carrier holds the cash of records no advance, and bad input writes nothing', async (t) => {
  const r = await setup(t, 'carrier')
  r.done(await r.open())
  const opened = await r.claim()
  assert.equal(opened.advanceAmount, '0')
  assert.equal(opened.advanceEntryId, null)
  // Invalid input is refused field by field and writes nothing.
  const before = await r.claims()
  for (const [input, field, message] of [
    [{ requestId: 'b1', kind: 'stolen' }, 'kind', 'stock.error.claimChoice'],
    [{ requestId: 'b2', liability: 'driver' }, 'liability', 'stock.error.claimChoice'],
    [{ requestId: 'b3', claimAmount: '0' }, 'claimAmount', 'stock.error.claimAmount'],
    [{ requestId: 'b4', claimAmount: '1.5' }, 'claimAmount', 'stock.error.claimAmount'],
    [{ requestId: 'b5', description: ' ' }, 'description', 'stock.error.claimRequired'],
    [{ requestId: 'b6', handlerId: 'nobody' }, 'handlerId', 'stock.error.claimHandler'],
  ] as const) {
    r.done(await r.move('withdrawn', { note: 'reset' }))
    const answer = await r.open(input)
    assert.deepEqual(r.refusal(answer), [field, message], JSON.stringify(input))
    r.done(await r.open({ requestId: `${input.requestId}-ok` }))
  }
  assert.equal((await r.claims()).length, before.length + 6)
})

test('claim: a retry returns the same claim, a reused request is refused and a fault rolls everything back', async (t) => {
  const r = await setup(t)
  const parcel = await r.shipment()
  const beforeClaims = await r.claims()
  const beforeBooks = await r.books()
  // Fail after the claim row and the parcel's mark are written, inside the same transaction.
  const adapter = r.app.adapter!
  const transaction = adapter.tx.bind(adapter)
  let hits = 0
  adapter.tx = (body) =>
    transaction((tx) =>
      body({
        ...tx,
        run: async (sql, params) => {
          const result = await tx.run(sql, params)
          if (/^UPDATE\s+"?stock_shipment"?\s/i.test(sql) && sql.includes('claimId')) {
            assert.equal((await tx.all('SELECT * FROM stock_shipment_claim')).length, beforeClaims.length + 1)
            hits++
            throw new Error('B6 injected failure after the claim and parcel writes')
          }
          return result
        },
      }),
    )
  try {
    await assert.rejects(() => r.open(), /B6 injected failure|500|internal/i)
  } finally {
    adapter.tx = transaction
  }
  assert.equal(hits, 1, 'the fault must observe the claim insert')
  assert.deepEqual(await r.claims(), beforeClaims)
  const after = await r.shipment()
  assert.equal(after.claimId ?? null, null)
  assert.equal(after.revision, parcel.revision)
  assert.deepEqual(await r.books(), beforeBooks)

  r.done(await r.open())
  const first = await r.claims()
  assert.equal(first.length, 1)
  assert.equal((await r.open()).duplicate, true)
  assert.deepEqual(await r.claims(), first)
  assert.equal(key(await r.open({ claimAmount: '200000' })), 'stock.error.claimReused')
  // A page that read the parcel before the claim is told it changed.
  assert.equal(
    key(await r.open({ requestId: 'stale', expectedRevision: parcel.revision })),
    'stock.error.deliveryChanged',
  )
  // Saving the same values is a no-op; a stale claim revision is refused.
  const claim = await r.claim()
  assert.equal(
    (await r.call('stock.saveShipmentClaim', { id: claim.id, liability: 'carrier' })).duplicate,
    true,
  )
  r.done(
    await r.call('stock.saveShipmentClaim', {
      id: claim.id,
      expectedRevision: claim.revision,
      claimAmount: '280000',
    }),
  )
  assert.equal(
    key(
      await r.call('stock.saveShipmentClaim', {
        id: claim.id,
        expectedRevision: claim.revision,
        claimAmount: '1',
      }),
    ),
    'stock.error.deliveryChanged',
  )
  assert.equal((await r.claim()).claimAmount, '280000')
  assert.deepEqual(await r.books(), beforeBooks)
})

test('claim: roles — the storekeeper works claims, Accounting and Sales only read them', async (t) => {
  const r = await setup(t)
  await r.app.fixture.call('user.syncRoleTemplates', {}, { actor: 'system:role-templates' })
  r.done(await r.open())
  const claim = await r.claim()
  const operator = await r.signIn('commerce.warehouse-operator')
  const accountant = await r.signIn('commerce.accountant')
  const sales = await r.signIn('commerce.sales-representative')
  const status = (err: unknown) => (err as { status: number }).status === 403
  r.done(
    (
      await operator.call<Row>('stock.saveShipmentClaim', {
        id: claim.id,
        expectedRevision: claim.revision,
        handlerId: '',
      })
    ).value,
  )
  assert.equal((await r.claim()).handlerId, null)
  r.done(
    (
      await operator.call<Row>('stock.moveShipmentClaim', {
        id: claim.id,
        to: 'submitted',
        carrierReference: 'GHN-9',
      })
    ).value,
  )
  const seen = (await accountant.call<Row>('stock.getShipment', { id: 'parcel' })).value
  assert.equal((seen.claims as Row[])[0]!.state, 'submitted')
  await assert.rejects(
    accountant.call('stock.moveShipmentClaim', { id: claim.id, to: 'withdrawn', note: 'x' }),
    status,
  )
  await assert.rejects(
    accountant.call('stock.openShipmentClaim', {
      id: 'parcel',
      requestId: 'a',
      kind: 'lost',
      description: 'x',
      claimAmount: '1',
    }),
    status,
  )
  // Sales follows its customers' parcels, so it reads the claim, but works none of it.
  assert.equal(
    ((await sales.call<Row>('stock.getShipment', { id: 'parcel' })).value.claims as Row[]).length,
    1,
  )
  await assert.rejects(sales.call('stock.saveShipmentClaim', { id: claim.id, liability: 'company' }), status)
  // The page offers the steps by the same grants.
  const page = async (client: typeof operator) =>
    (await client.get('/admin/stock/shipment/parcel/context?lang=en')).json() as Promise<{ data: Row }>
  const forOperator = (await page(operator)).data
  assert.deepEqual(forOperator.claimPermissions, {
    open: true,
    save: true,
    move: true,
    attach: true,
    evidence: true,
  })
  assert.equal((forOperator.claims as Row[])[0]!.handlerName, null)
  const forAccountant = (await page(accountant)).data
  assert.deepEqual(forAccountant.claimPermissions, {
    open: false,
    save: false,
    move: false,
    attach: false,
    evidence: true,
  })
  assert.equal(forAccountant.claimEvidenceHref, null)
})

test('claim: evidence is a private file of the claim, served only through the claim', async (t) => {
  const r = await setup(t)
  await r.app.fixture.call('user.syncRoleTemplates', {}, { actor: 'system:role-templates' })
  r.done(await r.open())
  const claim = await r.claim()
  const operator = await r.signIn('commerce.warehouse-operator')
  const cookie = Object.entries(operator.jar.toJSON())
    .map(([name, value]) => `${name}=${value}`)
    .join('; ')
  const url = `${r.app.baseUrl}/admin/stock/shipments/parcel/claim-evidence?lang=en`
  const screen = await fetch(url, { headers: { cookie } })
  assert.equal(screen.status, 200)
  assert.match(await screen.text(), /enctype="multipart\/form-data"/u)
  const body = new FormData()
  body.set('file', new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' }), 'dent.png')
  const posted = await fetch(url, { method: 'POST', headers: { cookie }, body, redirect: 'manual' })
  assert.equal(posted.status, 303)
  const evidence = (await r.claim()).evidence as Row[]
  assert.equal(evidence.length, 1)
  assert.equal(evidence[0]!.name, 'dent.png')
  const file = `/admin/stock/shipment-claims/${encodeURIComponent(String(claim.id))}/evidence/${encodeURIComponent(String(evidence[0]!.id))}`
  assert.equal((await operator.get(file)).status, 200)
  const accountant = await r.signIn('commerce.accountant')
  assert.equal((await accountant.get(file)).status, 200)
  // Sales reads the claim on its customer's parcel, so it sees the evidence too, but cannot add any.
  const sales = await r.signIn('commerce.sales-representative')
  assert.equal((await sales.get(file)).status, 200)
  assert.equal((await sales.get('/admin/stock/shipments/parcel/claim-evidence')).status, 403)
  assert.equal((await accountant.get('/admin/stock/shipments/parcel/claim-evidence')).status, 403)
  // A file another record owns is not the claim's evidence, even when someone names it.
  const stray = await r.app.adapter!.all(
    `SELECT id FROM storage_attachment WHERE "resModel" = 'stock.ShipmentClaim'`,
  )
  assert.equal(stray.length, 1)
  assert.equal(
    key(await r.call('stock.attachShipmentClaimEvidence', { id: claim.id, attachmentId: 'missing' })),
    'stock.error.claimEvidence',
  )
  assert.equal(
    (
      await operator.get(
        `/admin/stock/shipment-claims/${encodeURIComponent(String(claim.id))}/evidence/missing`,
      )
    ).status,
    404,
  )
})
