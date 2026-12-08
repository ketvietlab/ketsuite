import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { Row } from '@ketvietlab/ketjs'
import { seed } from './fixtures/stock/delivery.ts'

/**
 * The account that tracks customers' cash a carrier holds is configurable (`carrierCodAccountId`). A company
 * may track it on its receivables, the same account as what customers owe (131), detailed by the carrier as
 * its partner. One account then carries both debts, so they must stay apart by partner: the customer's debt
 * passes to the carrier when the carrier collects, and the carrier's clears when it settles, at each step.
 * The cases on a separate account (1388) stay in stock-delivery-http and stock-cod-custody-http.
 */

async function onReceivables(t: TestContext) {
  const r = await seed(t)
  await r.save('stock.saveAccountingSetting', {
    journalId: 'kho',
    valuationAccountId: '156',
    supplierAccountId: '151',
    productionAccountId: '1541',
    cogsAccountId: '632',
    gainAccountId: '711',
    lossAccountId: '811',
    deliveryFeeAccountId: '641',
    carrierCodAccountId: '131',
    receivableAccountId: '131',
    carrierPayableAccountId: '331',
  })
  assert.equal(((await r.call('stock.getAccountingSetting', {})) as Row).carrierCodAccountId, '131')
  /** The balance of an account, for one partner, or every partner when none is given. */
  const balance = async (accountId: string, partnerId?: string) =>
    (await r.app.adapter!.all('SELECT "accountId", "partnerId", balance FROM account_move_line'))
      .filter(
        (row) => row.accountId === accountId && (partnerId === undefined || row.partnerId === partnerId),
      )
      .reduce((sum, row) => sum + Number(row.balance), 0)
  /** What 131 says the carrier and the customer owe, and what it says overall. */
  const receivables = async () => [
    await balance('131', 'ghn:partner'),
    await balance('131', 'buyer'),
    await balance('131'),
  ]
  /** Statement of the carrier's day, posted and settled through the bank. */
  const settle = async () => {
    r.done(await r.call('stock.saveDeliveryStatement', { id: 'ds', carrierId: 'ghn', date: '2030-01-31' }))
    r.done(await r.call('stock.postDeliveryStatement', { id: 'ds' }))
    r.done(
      await r.call('stock.settleDeliveryStatement', { id: 'ds', paidDate: '2030-01-31', journalId: 'bank' }),
    )
    return (await r.call('stock.getDeliveryStatement', { id: 'ds' })) as Row
  }
  return { ...r, balance, receivables, settle }
}

test('carrier COD on 131: the carrier holds the customer’s cash on its own partner until it settles', async (t) => {
  const r = await onReceivables(t)
  await r.ship()
  // Handed over, nothing collected yet: neither owes anything on 131.
  assert.deepEqual(await r.receivables(), [0, 0, 0])

  r.done(await r.call('stock.deliverShipment', { id: 'parcel' }))
  const parcel = await r.shipment()
  assert.deepEqual(await r.entry(parcel.codEntryId), [
    ['131', 300000, 0, 'ghn:partner'],
    ['131', 0, 300000, 'buyer'],
  ])
  // The customer's 300 000 is the carrier's now, on the same account: apart by partner, nil overall.
  assert.deepEqual(await r.receivables(), [300000, -300000, 0])

  const statement = await r.settle()
  assert.equal(statement.state, 'paid')
  assert.deepEqual(await r.entry(statement.paymentEntryId), [
    ['331', 29500, 0, 'ghn:partner'],
    ['131', 0, 29500, 'ghn:partner'],
    ['1121', 270500, 0, null],
    ['131', 0, 270500, 'ghn:partner'],
  ])
  // Settled: the carrier owes nothing on 131 or 331; the customer's side is untouched by the carrier's.
  assert.deepEqual(await r.receivables(), [0, -300000, -300000])
  assert.equal(await r.balance('331', 'ghn:partner'), 0)
  assert.equal(await r.balance('1121'), 270500)
})

test('carrier COD on 131: a driver advance leaves only the rest on the carrier, which settles it', async (t) => {
  const r = await onReceivables(t)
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
  r.done(
    await r.call('stock.changeShipmentCodMode', {
      id: 'parcel',
      expectedRevision: (await r.shipment()).revision,
      codMode: 'advance',
      fundId: fund.id,
      advanceAmount: '200000',
    }),
  )
  await r.save('stock.bookShipment', { id: 'parcel', weight: '1' })
  await r.reserve()
  await r.save('stock.handOverShipment', { id: 'parcel' })
  // The driver advanced 200 000 in cash at handover; the customer still owes the whole order on 131.
  const handed = [await r.balance('131', 'ghn:partner'), await r.balance('131', 'buyer')]
  assert.equal(handed[0], 0, 'the carrier holds nothing before it collects')

  r.done(await r.call('stock.deliverShipment', { id: 'parcel' }))
  // Collected: the advance pays 200 000 of the customer's debt, the carrier holds the other 100 000.
  assert.equal(await r.balance('131', 'ghn:partner'), 100000)
  assert.equal(await r.balance('131', 'buyer'), handed[1]! - 300000)
  assert.equal(await r.balance('cash'), 200000)
  assert.equal(await r.balance('advance'), 0)

  const statement = await r.settle()
  assert.equal(statement.cod, '100000', 'the statement asks the carrier only for what it holds')
  // Settled: the carrier's 131 clears; the customer's is what it was once paid.
  assert.equal(await r.balance('131', 'ghn:partner'), 0)
  assert.equal(await r.balance('131', 'buyer'), handed[1]! - 300000)
  assert.equal(await r.balance('331', 'ghn:partner'), 0)
})
