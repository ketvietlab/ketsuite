import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { Row } from '@ketvietlab/ketjs'
import { seed } from './fixtures/stock/delivery.ts'

async function setup(t: TestContext, mode = 'carrier', handOver = true, deposit = '0', pickup = false) {
  const r = await seed(t)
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
  await r.save('partner.savePartner', { id: 'staff', kind: 'person', name: 'Shipper' })
  await r.fixture('user.createUser', {
    id: 'shipper',
    login: 'shipper',
    password: 'test-password',
    name: 'Shipper',
    partnerId: 'staff',
    defaultCompanyId: 'acme',
  })
  await r.fixture('user.grantCompany', { id: 'shipper-company', userId: 'shipper', companyId: 'acme' })
  await r.save('stock.saveCarrier', { id: 'ghn', codModes: ['carrier', 'advance', 'staff'] })
  if (deposit !== '0')
    await r.save('sale.collectOrderPayment', {
      id: 'deposit',
      orderId: 'order',
      fundId: fund.id,
      method: 'cash',
      amount: deposit,
    })
  const change = async (codMode: string, extra: Row = {}) =>
    r.call('stock.changeShipmentCodMode', {
      id: 'parcel',
      expectedRevision: (await r.shipment()).revision,
      codMode,
      fundId: fund.id,
      ...(codMode === 'staff' ? { custodianId: 'staff' } : {}),
      ...extra,
    })
  if (!pickup) {
    await r.save('stock.createShipment', { id: 'parcel', pickingId: 'order:delivery' })
    assert.equal((await r.shipment()).cod, String(300000 - Number(deposit)))
    assert.equal((await r.shipment()).codMode, 'carrier')
    assert.equal((await change(mode)).ok, true)
    await r.save('stock.saveShipment', {
      id: 'parcel',
      recipientName: 'COD recipient',
      recipientPhone: '0987654321',
      recipientStreet: '99 COD Street',
    })
    await r.save('stock.bookShipment', { id: 'parcel', weight: '1' })
    assert.equal((await r.shipment()).recipientName, 'COD recipient')
    assert.equal((await r.shipment()).collectionFundId, fund.id)
    assert.equal((await r.call('stock.saveShipment', { id: 'parcel', recipientName: 'Changed' })).ok, false)
    if (handOver) {
      await r.reserve()
      await r.save('stock.handOverShipment', { id: 'parcel' })
    }
  }
  const balance = async (accountId: string) =>
    (await r.app.adapter!.all('SELECT "accountId", balance FROM account_move_line'))
      .filter((row) => row.accountId === accountId)
      .reduce((sum, row) => sum + Number(row.balance), 0)
  return { ...r, fund, change, balance }
}
const error = (row: Row) => (row.errors as Row[] | undefined)?.[0]?.messageKey

for (const from of ['carrier', 'advance', 'staff'])
  for (const to of ['carrier', 'advance', 'staff'])
    if (from !== to) {
      test(`COD custody: delivered ${from} to ${to} reverses old custody without collecting twice`, async (t) => {
        const r = await setup(t, from)
        await r.save('stock.deliverShipment', { id: 'parcel' })
        assert.equal((await r.change(to)).ok, true)
        assert.equal(await r.balance('131'), -300000)
        assert.equal(await r.balance('cash'), to === 'advance' ? 300000 : 0)
        assert.equal(await r.balance('advance'), 0)
        assert.equal(await r.balance('1388'), to === 'carrier' ? 300000 : 0)
        assert.equal(await r.balance('staff-cash'), to === 'staff' ? 300000 : 0)
        const rows = (await r.call('sale.getCollectionWorkspace', { orderId: 'order' })).rows as Row[]
        assert.equal(rows.filter((row) => row.state !== 'withdrawn').length, 1)
        const before = (await r.shipment()).revision
        assert.equal((await r.change(to)).duplicate, true)
        assert.equal((await r.shipment()).revision, before)
      })
    }

// Snapshot every journal row: aggregate balances alone can hide an unwanted reversal pair.
async function custodySnapshot(r: Awaited<ReturnType<typeof setup>>) {
  return {
    shipment: await r.shipment(),
    moves: await r.app.adapter!.all('SELECT * FROM account_move ORDER BY id'),
    lines: await r.app.adapter!.all('SELECT * FROM account_move_line ORDER BY id'),
    collections: (await r.call('sale.getCollectionWorkspace', { orderId: 'order' })).rows,
  }
}

test('COD custody: changing mode before handover posts no journal entries', async (t) => {
  const r = await setup(t, 'carrier', false)
  const before = await custodySnapshot(r)
  assert.equal((await r.change('advance')).ok, true)
  const after = await custodySnapshot(r)
  assert.equal(after.shipment.codMode, 'advance')
  assert.deepEqual(after.moves, before.moves)
  assert.deepEqual(after.lines, before.lines)
  assert.deepEqual(after.collections, before.collections)
})

test('COD custody: a mode not supported by the carrier leaves custody unchanged', async (t) => {
  const r = await setup(t)
  await r.save('stock.saveCarrier', { id: 'ghn', codModes: ['carrier'] })
  const before = await custodySnapshot(r)
  assert.equal(error(await r.change('advance')), 'sale.collection.error.method')
  assert.deepEqual(await custodySnapshot(r), before)
})

test('COD custody: failure after reversal rolls back entries, collection and shipment together', async (t) => {
  const r = await setup(t, 'staff')
  await r.save('stock.deliverShipment', { id: 'parcel' })
  const before = await custodySnapshot(r)
  assert.ok(before.shipment.codEntryId)
  assert.ok(before.shipment.collectionId)
  // The handler validates this limit after reversing the old entry and withdrawing custody.
  assert.equal(error(await r.change('advance', { advanceAmount: '300001' })), 'sale.collection.error.exceeds')
  assert.deepEqual(await custodySnapshot(r), before)
  assert.equal((await r.change('advance')).ok, true)
  assert.equal(await r.balance('cash'), 300000)
  assert.equal(await r.balance('staff-cash'), 0)
})

test('COD custody: settled carrier COD requires undoing settlement before correction', async (t) => {
  const r = await setup(t)
  await r.save('stock.deliverShipment', { id: 'parcel' })
  await r.save('stock.saveDeliveryStatement', { id: 'statement', carrierId: 'ghn', date: '2030-01-31' })
  await r.save('stock.postDeliveryStatement', { id: 'statement' })
  await r.save('stock.settleDeliveryStatement', {
    id: 'statement',
    paidDate: '2030-01-31',
    journalId: 'bank',
  })
  const before = await custodySnapshot(r)
  assert.equal(error(await r.change('advance')), 'sale.collection.error.statementBlocked')
  assert.deepEqual(await custodySnapshot(r), before)
})

test('COD custody: a draft carrier statement blocks changing mode with no ledger writes', async (t) => {
  const r = await setup(t)
  await r.save('stock.deliverShipment', { id: 'parcel' })
  await r.save('stock.saveDeliveryStatement', { id: 'statement', carrierId: 'ghn', date: '2030-01-31' })
  const before = await r.shipment()
  assert.equal(error(await r.change('advance')), 'sale.collection.error.statementBlocked')
  assert.deepEqual(await r.shipment(), before)
  assert.equal(await r.balance('cash'), 0)
})

test('COD custody: received employee cash blocks correction until hand-in is reversed', async (t) => {
  const r = await setup(t, 'staff')
  await r.save('stock.deliverShipment', { id: 'parcel' })
  const parcel = await r.shipment()
  await r.save('sale.submitCollectionHandin', {
    id: 'handin',
    fundId: r.fund.id,
    custodianId: 'staff',
    amount: '300000',
    allocations: [{ collectionId: parcel.collectionId, amount: '300000' }],
  })
  assert.equal(error(await r.change('advance')), 'sale.collection.error.handinBlocked')
  await r.save('sale.decideCollectionHandin', { id: 'handin', action: 'approve', expectedRevision: 0 })
  assert.equal(error(await r.change('carrier')), 'sale.collection.error.handinBlocked')
  await r.save('sale.decideCollectionHandin', {
    id: 'handin',
    action: 'reverse',
    expectedRevision: 1,
    reason: 'Correct COD collection',
  })
  assert.equal((await r.change('carrier')).ok, true)
  assert.equal(await r.balance('cash'), 0)
  assert.equal(await r.balance('1388'), 300000)
})

test('COD custody: partial driver advance leaves only the remainder for the carrier statement', async (t) => {
  const r = await setup(t, 'advance')
  assert.equal((await r.change('advance', { advanceAmount: '200000' })).ok, true)
  await r.save('stock.deliverShipment', { id: 'parcel' })
  assert.equal(await r.balance('cash'), 200000)
  assert.equal(await r.balance('advance'), 0)
  assert.equal(await r.balance('1388'), 100000)
  await r.save('stock.saveDeliveryStatement', { id: 'statement', carrierId: 'ghn', date: '2030-01-31' })
  assert.equal((await r.call('stock.getDeliveryStatement', { id: 'statement' })).cod, '100000')
})

test('COD custody: failed returned advance is refunded; correction preserves zero net cash', async (t) => {
  const r = await setup(t, 'advance')
  await r.save('stock.failShipment', { id: 'parcel', reason: 'Customer absent' })
  await r.save('stock.returnShipment', { id: 'parcel' })
  assert.equal(await r.balance('cash'), 0)
  assert.equal(await r.balance('advance'), 0)
  assert.equal((await r.change('carrier')).ok, true)
  assert.equal((await r.change('advance')).ok, true)
  assert.equal(await r.balance('cash'), 0)
  assert.equal(await r.balance('131'), 0)
})

test('COD custody: cash freight is a separate expense and is excluded from carrier settlement', async (t) => {
  const r = await setup(t, 'advance'),
    parcel = await r.shipment()
  await r.save('stock.payShipmentFreight', {
    id: 'parcel',
    requestId: 'freight',
    expectedRevision: parcel.revision,
    amount: parcel.shippingFee,
  })
  assert.equal(await r.balance('cash'), 300000 - Number(parcel.shippingFee))
  await r.save('stock.deliverShipment', { id: 'parcel' })
  await r.save('stock.saveDeliveryStatement', { id: 'statement', carrierId: 'ghn', date: '2030-01-31' })
  const statement = await r.call('stock.getDeliveryStatement', { id: 'statement' })
  assert.equal(statement.fees, '0')
})

test('COD custody: partial delivery refunds the excess advance and creates only selected goods return', async (t) => {
  const r = await setup(t, 'advance'),
    parcel = await r.shipment(),
    line = (parcel.returnLines as Row[])[0]!
  const args = {
    id: 'parcel',
    expectedRevision: parcel.revision,
    amount: '200000',
    reason: 'One item rejected',
    lines: [{ moveId: line.id, quantity: '1' }],
  }
  await r.save('stock.partialDelivery', args)
  assert.equal((await r.call('stock.partialDelivery', args)).duplicate, true)
  assert.equal(await r.balance('cash'), 200000)
  assert.equal(await r.balance('advance'), 0)
  assert.equal(await r.balance('131'), -200000)
  const back = (
    await r.app.adapter!.all(
      `SELECT "productUomQty" FROM stock_move WHERE "pickingId" = 'parcel:partial-return'`,
    )
  )[0]!
  assert.equal(String(back.productUomQty), '1')
})

test('COD custody: payment by bank at delivery clears parcel COD without posting cash', async (t) => {
  const r = await setup(t, 'staff')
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
  await r.save('sale.collectOrderPayment', {
    id: 'transfer',
    orderId: 'order',
    fundId: r.fund.id,
    method: 'bank',
    bankAccountId: 'bank',
    bankShipmentId: 'parcel',
    amount: '300000',
  })
  assert.equal((await r.shipment()).cod, '0')
  await r.save('sale.withdrawCollection', {
    id: 'transfer',
    expectedRevision: 0,
    reason: 'Customer changed mind',
  })
  assert.equal((await r.shipment()).cod, '300000')
  await r.save('sale.collectOrderPayment', {
    id: 'transfer2',
    orderId: 'order',
    fundId: r.fund.id,
    method: 'bank',
    bankAccountId: 'bank',
    bankShipmentId: 'parcel',
    amount: '300000',
  })
  await r.save('stock.deliverShipment', { id: 'parcel' })
  assert.equal(await r.balance('131'), 0)
  assert.equal(await r.balance('staff-cash'), 0)
  assert.deepEqual((await r.call('sale.getCollectionWorkspace', { orderId: 'order' })).totals, {
    received: '0',
    pending: '300000',
    remaining: '0',
    currency: 'VND',
  })
})

test('COD custody: counter payment after handover reduces open COD to prevent double collection', async (t) => {
  const r = await setup(t, 'staff')
  await r.save('sale.collectOrderPayment', {
    id: 'counter',
    orderId: 'order',
    fundId: r.fund.id,
    method: 'cash',
    amount: '300000',
  })
  assert.equal((await r.shipment()).cod, '0')
  await r.save('stock.deliverShipment', { id: 'parcel' })
  assert.equal(await r.balance('131'), -300000)
  assert.equal(await r.balance('cash'), 300000)
  assert.equal(await r.balance('staff-cash'), 0)
})

test('COD custody: closing a short bank declaration restores open COD; undo reserves it again', async (t) => {
  const r = await setup(t, 'staff')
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
  await r.save('account.saveBankImportProfile', {
    id: 'csv',
    name: 'CSV',
    format: 'csv',
    balancePolicy: 'block',
    mapping: {
      bookingDate: 'date',
      amount: 'amount',
      reference: 'reference',
      externalId: 'externalId',
      providerState: 'state',
    },
  })
  await r.save('sale.collectOrderPayment', {
    id: 'transfer',
    orderId: 'order',
    fundId: r.fund.id,
    method: 'bank',
    bankAccountId: 'bank',
    amount: '300000',
  })
  await r.save('account.importBankStatement', {
    id: 'incoming',
    bankAccountId: 'bank',
    profileId: 'csv',
    rows: [
      { date: '2026-11-04', amount: '200000', reference: 'order', externalId: 'incoming', state: 'posted' },
    ],
    openingBalance: '0',
    closingBalance: '200000',
    sourceChecksum: 'incoming',
  })
  const tx = ((await r.call('sale.getCollectionChoices', {})).transactions as Row[]).find(
    (row) => row.externalId === 'incoming',
  )!
  await r.save('sale.matchCollections', {
    id: 'match',
    transactionId: tx.id,
    allocations: [{ collectionId: 'transfer', amount: '200000' }],
  })
  await r.save('sale.closeCollectionDeclaration', {
    id: 'transfer',
    expectedRevision: 1,
    reason: 'Customer will pay remaining COD',
  })
  assert.equal((await r.shipment()).cod, '100000')
  await r.save('sale.reverseCollectionBankMatch', { transactionId: tx.id, reason: 'Incorrect bank receipt' })
  assert.equal((await r.shipment()).cod, '0')
  await r.save('sale.withdrawCollection', {
    id: 'transfer',
    expectedRevision: 3,
    reason: 'Collect full COD instead',
  })
  assert.equal((await r.shipment()).cod, '300000')
})

for (const mode of ['carrier', 'advance', 'staff']) {
  test(`COD regression CH2/CH3/CH7: prepaid deposit reduces ${mode} COD and survives return`, async (t) => {
    const r = await setup(t, mode, true, '100000')
    assert.equal((await r.shipment()).cod, '200000')
    assert.equal(await r.balance('cash'), mode === 'advance' ? 300000 : 100000)
    assert.equal(await r.balance('131'), -100000)
    await r.save('stock.failShipment', { id: 'parcel', reason: 'Buyer absent' })
    await r.save('stock.returnShipment', { id: 'parcel' })
    const returned = await custodySnapshot(r)
    await r.save('stock.returnShipment', { id: 'parcel' })
    assert.deepEqual(await custodySnapshot(r), returned)
    assert.equal(await r.balance('cash'), 100000)
    assert.equal(await r.balance('advance'), 0)
    assert.equal(await r.balance('131'), -100000)
    const ws = await r.call('sale.getCollectionWorkspace', { orderId: 'order' })
    assert.deepEqual(ws.totals, { received: '100000', pending: '0', remaining: '200000', currency: 'VND' })
    assert.equal((ws.rows as Row[]).filter((row) => row.state !== 'withdrawn').length, 1)
  })
}

test('COD regression B4: return freight rolls back after journal and shipment writes, retries once and excludes both fees from statement', async (t) => {
  const r = await setup(t, 'advance')
  const snapshot = async () => ({
    ...(await custodySnapshot(r)),
    shipmentRows: await r.app.adapter!.all('SELECT * FROM stock_shipment ORDER BY id'),
  })
  const outgoing = (await r.shipment()).shippingFee
  await r.save('stock.payShipmentFreight', {
    id: 'parcel',
    requestId: 'outgoing',
    expectedRevision: (await r.shipment()).revision,
    amount: outgoing,
  })
  const early = await snapshot()
  assert.equal(
    (
      await r.call('stock.payShipmentFreight', {
        id: 'parcel',
        requestId: 'early-return',
        expectedRevision: (await r.shipment()).revision,
        amount: '10000',
        returnFee: '10000',
        reason: 'Too early',
      })
    ).ok,
    false,
  )
  assert.deepEqual(await snapshot(), early)
  await r.save('stock.failShipment', { id: 'parcel', reason: 'Refused' })
  await r.save('stock.returnShipment', { id: 'parcel' })
  const request = {
    id: 'parcel',
    requestId: 'return-fee',
    expectedRevision: (await r.shipment()).revision,
    amount: '10000',
    returnFee: '10000',
  }
  const before = await snapshot()
  assert.equal((await r.call('stock.payShipmentFreight', request)).ok, false)
  assert.deepEqual(await snapshot(), before)
  // Fail only after the final Shipment write; prove the journal and both lines
  // already exist in the same real transaction before asking it to roll back.
  const adapter = r.app.adapter!
  const transaction = adapter.tx.bind(adapter)
  let faultHits = 0
  adapter.tx = (body) =>
    transaction((tx) =>
      body({
        ...tx,
        run: async (sql, params) => {
          const result = await tx.run(sql, params)
          if (/^UPDATE\s+"?stock_shipment"?/i.test(sql) && sql.includes('freightPaid')) {
            const move = (
              await tx.all("SELECT * FROM account_move WHERE id = 'shipment-freight:return-fee'")
            )[0]!
            assert.equal(move.state, 'posted')
            const lines = await tx.all(
              `SELECT * FROM account_move_line WHERE "moveId" = 'shipment-freight:return-fee'`,
            )
            assert.equal(lines.length, 2)
            assert.equal(
              lines.reduce((sum, line) => sum + Number(line.debit), 0),
              10000,
            )
            assert.equal(
              lines.reduce((sum, line) => sum + Number(line.credit), 0),
              10000,
            )
            const parcel = (await tx.all("SELECT * FROM stock_shipment WHERE id = 'parcel'"))[0]!
            assert.equal(Number(parcel.freightPaid), Number(outgoing) + 10000)
            assert.equal(Number(parcel.revision), Number(request.expectedRevision) + 1)
            faultHits++
            throw new Error('B4 injected failure after freight journal and shipment writes')
          }
          return result
        },
      }),
    )
  try {
    await assert.rejects(
      () => r.call('stock.payShipmentFreight', { ...request, reason: 'Carrier return charge' }),
      /B4 injected failure|500|internal/i,
    )
  } finally {
    adapter.tx = transaction
  }
  assert.equal(faultHits, 1, 'the injected fault must observe completed journal and Shipment writes')
  assert.deepEqual(await snapshot(), before, 'all journal rows and Shipment fields roll back')
  await r.save('stock.payShipmentFreight', { ...request, reason: 'Carrier return charge' })
  const after = await snapshot()
  assert.equal(after.moves.length, before.moves.length + 1)
  assert.equal(after.lines.length, before.lines.length + 2)
  assert.equal(
    (await r.call('stock.payShipmentFreight', { ...request, reason: 'Carrier return charge' })).duplicate,
    true,
  )
  assert.deepEqual(await snapshot(), after)
  assert.equal(
    (
      await r.call('stock.payShipmentFreight', {
        ...request,
        amount: '9999',
        reason: 'Carrier return charge',
      })
    ).ok,
    false,
  )
  assert.deepEqual(await snapshot(), after)
  const total = Number(outgoing) + 10000
  assert.equal(await r.balance('cash'), -total)
  assert.equal(await r.balance('641'), total)
  assert.equal(await r.balance('advance'), 0)
  assert.equal(Number((await r.shipment()).shippingFee), total)
  assert.equal(Number((await r.shipment()).freightPaid), total)
  await r.save('stock.saveDeliveryStatement', {
    id: 'returned-statement',
    carrierId: 'ghn',
    date: '2030-01-31',
  })
  const statement = await r.call('stock.getDeliveryStatement', { id: 'returned-statement' })
  assert.equal(statement.fees, '0')
  assert.equal(await r.balance('641'), total)
})

test('COD regression CH9: prepaid order and store pickup collect only remaining cash without carrier COD', async (t) => {
  const r = await setup(t, 'carrier', false, '100000', true)
  const payment = {
    id: 'pickup-balance',
    orderId: 'order',
    fundId: r.fund.id,
    method: 'cash',
    amount: '200000',
  }
  await r.save('sale.collectOrderPayment', payment)
  const before = await r.app.adapter!.all('SELECT * FROM account_move_line ORDER BY id')
  assert.equal((await r.call('sale.collectOrderPayment', payment)).duplicate, true)
  assert.equal((await r.call('sale.collectOrderPayment', { ...payment, id: 'double-pickup' })).ok, false)
  assert.deepEqual(await r.app.adapter!.all('SELECT * FROM account_move_line ORDER BY id'), before)
  await r.reserve()
  await r.save('stock.completePicking', { id: 'order:delivery' })
  assert.equal(await r.balance('cash'), 300000)
  assert.equal(await r.balance('131'), -300000)
  assert.equal(await r.balance('1388'), 0)
  assert.equal(await r.balance('advance'), 0)
  assert.equal((await r.app.adapter!.all('SELECT id FROM stock_shipment')).length, 0)
  const ws = await r.call('sale.getCollectionWorkspace', { orderId: 'order' })
  assert.deepEqual(ws.totals, { received: '300000', pending: '0', remaining: '0', currency: 'VND' })
  assert.equal((ws.rows as Row[]).length, 2)
})

for (const deposit of ['100000', '300000']) {
  test(`COD regression CH2/CH3: deposit ${deposit} before shipment collects only remainder on delivery`, async (t) => {
    const r = await setup(t, 'carrier', true, deposit)
    assert.equal((await r.shipment()).cod, String(300000 - Number(deposit)))
    await r.save('stock.deliverShipment', { id: 'parcel' })
    const delivered = await custodySnapshot(r)
    await r.save('stock.deliverShipment', { id: 'parcel' })
    assert.deepEqual(await custodySnapshot(r), delivered)
    assert.equal(await r.balance('cash'), Number(deposit))
    assert.equal(await r.balance('1388'), 300000 - Number(deposit))
    assert.equal(await r.balance('131'), -300000)
    assert.equal(await r.balance('advance'), 0)
    const ws = await r.call('sale.getCollectionWorkspace', { orderId: 'order' })
    assert.deepEqual(ws.totals, { received: '300000', pending: '0', remaining: '0', currency: 'VND' })
    assert.equal((ws.rows as Row[]).length, deposit === '300000' ? 1 : 2)
    assert.equal(
      (
        await r.call('sale.collectOrderPayment', {
          id: 'double',
          orderId: 'order',
          fundId: r.fund.id,
          method: 'cash',
          amount: '1',
        })
      ).ok,
      false,
    )
    assert.deepEqual(await custodySnapshot(r), delivered)
  })
}

async function receiptBatch(t: TestContext, reserveSecond = true) {
  const r = await setup(t, 'advance', false)
  await r.reserve()
  await r.save('sale.createOrder', { id: 'second', partnerId: 'buyer', warehouseId: 'wh' })
  await r.add({
    id: 'second-line',
    orderId: 'second',
    productUomId: 'each',
    productUomQty: '1',
    priceUnit: '100000',
  })
  await r.save('sale.confirmOrder', { id: 'second' })
  await r.app.adapter!.run('UPDATE sale_order SET "paymentTermId" = ? WHERE id = ?', ['now', 'second'])
  await r.save('stock.confirmPicking', { id: 'second:delivery' })
  await r.save('stock.createShipment', { id: 'parcel2', pickingId: 'second:delivery' })
  const second = await r.shipment('parcel2')
  await r.save('stock.changeShipmentCodMode', {
    id: 'parcel2',
    expectedRevision: second.revision,
    codMode: 'advance',
    fundId: r.fund.id,
  })
  await r.save('stock.bookShipment', { id: 'parcel2', weight: '1' })
  if (reserveSecond) await r.reserve('second:delivery')
  const input = {
    receiptId: 'receipt',
    ids: ['parcel', 'parcel2'],
    handedBy: 'Synthetic driver',
    amount: '350000',
    reason: 'Driver paid partially',
    allocations: [
      { shipmentId: 'parcel', amount: '300000' },
      { shipmentId: 'parcel2', amount: '50000' },
    ],
  }
  return { ...r, input }
}

test('COD Account T17: confirmed batch records actual allocation and session receiver, retries once', async (t) => {
  const r = await receiptBatch(t)
  assert.equal((await r.call('stock.handOverShipments', { ...r.input, reason: '' })).ok, false)
  assert.equal(await r.balance('cash'), 0)
  for (const input of [
    { ...r.input, allocations: r.input.allocations.slice(0, 1) },
    { ...r.input, amount: '349999' },
    {
      ...r.input,
      allocations: [
        { shipmentId: 'parcel', amount: '350000' },
        { shipmentId: 'parcel2', amount: '0' },
      ],
    },
  ])
    assert.equal((await r.call('stock.handOverShipments', input)).ok, false)
  assert.equal(await r.balance('cash'), 0)
  await r.save('stock.handOverShipments', r.input)
  assert.equal(await r.balance('cash'), 350000)
  assert.equal((await r.shipment('parcel2')).advanceAmount, '50000')
  const receipts = await r.app.adapter!.all('SELECT * FROM stock_shipment_handover')
  assert.equal(receipts.length, 1)
  assert.equal(receipts[0]!.receivedBy, 'owner')
  assert.equal(receipts[0]!.handedBy, 'Synthetic driver')
  assert.equal(String(receipts[0]!.advanceAmount), '350000')
  assert.equal((await r.call('stock.handOverShipments', r.input)).duplicate, true)
  assert.equal((await r.call('stock.handOverShipments', { ...r.input, amount: '400000' })).ok, false)
  assert.equal(await r.balance('cash'), 350000)
  assert.equal((await r.app.adapter!.all('SELECT * FROM stock_shipment_handover')).length, 1)
})

test('COD Account T17: refusal on second parcel rolls back first cash, picking and receipt', async (t) => {
  const r = await receiptBatch(t, false)
  const before = await custodySnapshot(r)
  const picking = await r.call('stock.getPicking', { id: 'order:delivery' })
  assert.equal((await r.call('stock.handOverShipments', r.input)).ok, false)
  assert.deepEqual(await custodySnapshot(r), before)
  assert.deepEqual(await r.call('stock.getPicking', { id: 'order:delivery' }), picking)
  assert.equal((await r.app.adapter!.all('SELECT * FROM stock_shipment_handover')).length, 0)
  await r.reserve('second:delivery')
  await r.save('stock.handOverShipments', r.input)
  assert.equal(await r.balance('cash'), 350000)
})

for (const mixed of ['carrier', 'fund'])
  test(`COD Account T17: refuses mixed ${mixed} before any cash entry`, async (t) => {
    const r = await receiptBatch(t)
    if (mixed === 'carrier') {
      await r.save('stock.saveCarrier', {
        id: 'other-carrier',
        code: 'OTHER',
        name: 'Other',
        baseFee: '0',
        extraKgFee: '0',
        codFeeRate: '0',
        codModes: ['advance'],
      })
      await r.app.adapter!.run('UPDATE stock_shipment SET "carrierId" = ? WHERE id = ?', [
        'other-carrier',
        'parcel2',
      ])
    } else {
      await r.save('company.saveBranch', {
        id: 'other-branch',
        companyId: 'acme',
        name: 'Other branch',
        code: 'OTH',
      })
      const fund = await r.fixture('sale.saveBranchFund', {
        branchId: 'other-branch',
        journalId: 'cash',
        receivableAccountId: '131',
        employeeAccountId: 'staff-cash',
        advanceAccountId: 'advance',
        transitAccountId: 'transit',
        cashLimit: '10000000',
        differenceLimit: '50000',
      })
      await r.app.adapter!.run('UPDATE stock_shipment SET "collectionFundId" = ? WHERE id = ?', [
        fund.id,
        'parcel2',
      ])
    }
    const before = await custodySnapshot(r)
    assert.equal((await r.call('stock.handOverShipments', r.input)).ok, false)
    assert.deepEqual(await custodySnapshot(r), before)
    assert.equal((await r.app.adapter!.all('SELECT * FROM stock_shipment_handover')).length, 0)
  })

test('COD Account T17: a warehouse role confirms carrier-COD handover; advances still need the collection read', async (t) => {
  const r = await setup(t, 'carrier', false)
  await r.reserve()
  // The job roles are installed from the deployment's templates, as a tenant's are.
  await r.app.fixture.call(
    'user.syncRoleTemplates',
    {},
    { actor: 'system:role-templates', scope: { company: 'acme', branches: null } },
  )
  await r.fixture('user.createUser', {
    id: 'storekeeper',
    login: 'storekeeper',
    password: 'test-password',
    name: 'Storekeeper',
    defaultCompanyId: 'acme',
  })
  await r.fixture('user.grantCompany', {
    id: 'storekeeper-company',
    userId: 'storekeeper',
    companyId: 'acme',
  })
  await r.fixture('user.assignRole', {
    id: 'storekeeper-role',
    userId: 'storekeeper',
    roleId: 'commerce.warehouse-operator',
  })
  const keeper = r.app.client.anonymous()
  await keeper.login({ login: 'storekeeper', password: 'test-password' })
  // The default warehouse role holds no collection grant.
  await assert.rejects(
    () => keeper.call('sale.getCollectionChoices', {}),
    (error) => (error as { status?: number }).status === 403,
  )
  const path = '/admin/stock/shipments/handover?company=acme&lang=vi&id=parcel'
  const page = await keeper.get(path)
  assert.equal(page.status, 200)
  assert.match(await page.text(), /Xác nhận nhận tiền và bàn giao/u)
  const confirmed = await keeper.post(
    path,
    new URLSearchParams({
      receiptId: 'keeper-receipt',
      handedBy: 'Synthetic packer',
      amount: '0',
      reason: '',
      allocations: JSON.stringify({ added: [], removed: [], updated: [] }),
    }),
    {
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin: new URL(r.app.baseUrl).origin },
      redirect: 'manual',
    },
  )
  assert.equal(confirmed.status, 303, await confirmed.text())
  assert.equal((await r.shipment()).state, 'shipping')
  assert.equal(await r.balance('cash'), 0)

  // A parcel whose cash the branch advanced moves money: the same person is turned away.
  await r.save('sale.createOrder', { id: 'second', partnerId: 'buyer', warehouseId: 'wh' })
  await r.add({
    id: 'second-line',
    orderId: 'second',
    productUomId: 'each',
    productUomQty: '1',
    priceUnit: '100000',
  })
  await r.save('sale.confirmOrder', { id: 'second' })
  await r.app.adapter!.run('UPDATE sale_order SET "paymentTermId" = ? WHERE id = ?', ['now', 'second'])
  await r.save('stock.confirmPicking', { id: 'second:delivery' })
  await r.save('stock.createShipment', { id: 'parcel2', pickingId: 'second:delivery' })
  await r.save('stock.changeShipmentCodMode', {
    id: 'parcel2',
    expectedRevision: (await r.shipment('parcel2')).revision,
    codMode: 'advance',
    fundId: r.fund.id,
  })
  await r.save('stock.bookShipment', { id: 'parcel2', weight: '1' })
  assert.equal(
    (await keeper.get('/admin/stock/shipments/handover?company=acme&lang=vi&id=parcel2')).status,
    403,
  )
  assert.equal(
    (await r.app.client.get('/admin/stock/shipments/handover?company=acme&lang=vi&id=parcel2')).status,
    200,
  )
})
