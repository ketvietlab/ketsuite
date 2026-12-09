import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { Row } from '@ketvietlab/ketjs'
import { setup } from './fixtures/sale/commerce.ts'

async function seed(t: TestContext) {
  const r = await setup(t)
  await r.save('stock.configureProduct', { templateId: 'goods', isStorable: true, tracking: 'none' })
  for (const [id, accountType] of [
    ['156', 'asset_current'],
    ['cash', 'asset_cash'],
    ['equity', 'equity'],
  ] as const)
    await r.save('account.saveAccount', { id, code: id, name: id, accountType })
  await r.save('account.saveJournal', { id: 'opening', name: 'Opening', code: 'OPEN', type: 'general' })
  await r.save('stock.saveAccountingSetting', { valuationAccountId: '156' })
  const prepare = async (id = 'batch') =>
    r.save('account.prepareOpeningBatch', {
      id,
      accountingDate: '2030-01-01',
      journalId: 'opening',
      sourceChecksum: (id === 'batch' ? 'a' : 'b').repeat(64),
      controlDebit: '1500',
      controlCredit: '1500',
      lines: [
        { sourceKey: 'goods', accountId: '156', description: 'Goods', debit: '1000', credit: '0' },
        { sourceKey: 'cash', accountId: 'cash', description: 'Cash', debit: '500', credit: '0' },
        { sourceKey: 'equity', accountId: 'equity', description: 'Equity', debit: '0', credit: '1500' },
      ],
    })
  const batch = await prepare()
  const positions = [{ productId: r.productId, locationId: 'wh:stock', quantity: '4', value: '1000' }]
  const post = (overrides: Row = {}) =>
    r.call('stock.postOpeningInventory', { batchId: 'batch', expectedRevision: 0, positions, ...overrides })
  const rows = (table: string) => r.app.adapter!.all(`SELECT * FROM ${table}`)
  return { ...r, prepare, batch, positions, post, rows }
}

test('C26 opening stock posts the full balanced batch once and matches inventory accounting', async (t) => {
  const r = await seed(t)
  const result = await r.post()
  assert.equal(result.ok, true, JSON.stringify(result))
  assert.equal(result.moveId, r.batch.moveId)
  assert.equal((await r.rows('account_move')).filter((row) => row.state === 'posted').length, 1)
  assert.equal((await r.rows('account_move_line')).filter((row) => row.accountId === '156').length, 1)
  assert.equal(Number((await r.rows('stock_quant'))[0]!.quantity), 4)
  assert.equal(
    new Date(String((await r.rows('stock_quant'))[0]!.inDate)).toISOString(),
    '2030-01-01T00:00:00.000Z',
  )
  const layer = (await r.rows('stock_valuation_layer'))[0]!
  assert.equal(layer.kind, 'opening')
  assert.equal(layer.accountMoveId, result.moveId)
  assert.equal(Number(layer.value), 1000)
  const valuation = await r.call('stock.listValuation', {})
  assert.equal(valuation.totalValue, '1000')
  assert.equal((valuation.rows as Row[])[0]!.averageCost, '250')
  assert.equal((await r.post()).ok, true)
  assert.equal((await r.rows('stock_valuation_layer')).length, 1)
  assert.equal((await r.rows('account_move_line')).length, 3)
  assert.equal((await r.post({ positions: [{ ...r.positions[0], quantity: '5' }] })).ok, false)
  await r.save('stock.saveAccountingSetting', {
    journalId: 'opening',
    valuationAccountId: '156',
    supplierAccountId: 'equity',
    productionAccountId: 'equity',
    cogsAccountId: 'equity',
    gainAccountId: 'equity',
    lossAccountId: 'equity',
  })
  await r.save('stock.saveLocation', { id: 'count', name: 'Count', usage: 'inventory' })
  await r.save('stock.adjustInventory', {
    id: 'after-opening',
    productId: r.productId,
    locationId: 'wh:stock',
    inventoryLocationId: 'count',
    productUomId: 'each',
    countedQuantity: '3',
  })
  assert.equal((await r.call('stock.listValuation', {})).totalValue, '750')
  assert.equal(
    (await r.rows('account_move_line'))
      .filter((row) => row.accountId === '156')
      .reduce((sum, row) => sum + Number(row.debit) - Number(row.credit), 0),
    750,
  )
})

/** Every row the opening writes or reads back, so a refusal can be shown to leave all of it as it was. */
const OPENING_TABLES = [
  'stock_quant',
  'stock_product_valuation',
  'stock_valuation_layer',
  'stock_opening_inventory',
  'account_opening_batch',
  'account_move',
  'account_move_line',
  'product_cost',
]

test('C26 a locked opening rolls back quantities, valuation, claim and batch revision', async (t) => {
  const r = await seed(t)
  await r.save('account.changePeriodLock', {
    id: 'lock',
    scope: 'all',
    through: '2030-01-31',
    reason: 'Close',
  })
  const snapshot = async () =>
    Object.fromEntries(await Promise.all(OPENING_TABLES.map(async (table) => [table, await r.rows(table)])))
  const before = await snapshot()
  // The lock refuses the entry only when it is posted, after quantities, layers, averages and costs
  // were written in the same transaction: all of them go back.
  assert.equal((await r.post()).ok, false)
  assert.deepEqual(await snapshot(), before)
  for (const table of [
    'stock_quant',
    'stock_product_valuation',
    'stock_valuation_layer',
    'stock_opening_inventory',
  ])
    assert.equal((await r.rows(table)).length, 0, table)
  const batch = (await r.rows('account_opening_batch'))[0]!
  assert.equal(batch.state, 'validated')
  assert.equal(Number(batch.revision), 0)
  assert.equal((await r.rows('account_move'))[0]!.state, 'draft')

  // Reopened, the same call posts once, and the stock value is what accounting holds on 156.
  await r.save('account.changePeriodLock', {
    id: 'reopen',
    scope: 'all',
    through: '2029-12-31',
    reason: 'Reopen for the opening',
  })
  const retried = await r.post()
  assert.equal(retried.ok, true, JSON.stringify(retried))
  assert.equal((await r.post()).ok, true)
  assert.equal((await r.rows('stock_valuation_layer')).length, 1)
  assert.equal((await r.call('stock.listValuation', {})).totalValue, '1000')
  assert.equal(
    (await r.rows('account_move_line'))
      .filter((row) => row.accountId === '156')
      .reduce((sum, row) => sum + Number(row.debit) - Number(row.credit), 0),
    1000,
  )
})

test('C26 with the agreed receipt account 151, an opening, a supplier receipt and its bill put the goods on 156 once', async (t) => {
  const r = await seed(t)
  assert.equal((await r.post()).ok, true)
  for (const [id, accountType, reconcile] of [
    ['151', 'asset_current', false],
    ['632', 'expense_direct_cost', false],
    ['3311', 'liability_payable', true],
  ] as const)
    await r.save('account.saveAccount', { id, code: id, name: id, accountType, reconcile })
  await r.save('account.saveJournal', { id: 'purchases', name: 'Purchases', code: 'PUR', type: 'purchase' })
  // D-6: a supplier receipt credits 151 and its bill moves 151 to 331.
  await r.save('stock.saveAccountingSetting', {
    journalId: 'opening',
    valuationAccountId: '156',
    supplierAccountId: '151',
    productionAccountId: 'equity',
    cogsAccountId: '632',
    gainAccountId: 'equity',
    lossAccountId: 'equity',
  })
  await r.save('partner.savePartner', { id: 'vendor', kind: 'company', name: 'Vendor' })
  await r.save('partner.grantRole', { id: 'vendor-role', partnerId: 'vendor', role: 'supplier' })
  await r.save('purchase.createOrder', { id: 'po', partnerId: 'vendor', pickingTypeId: 'wh:incoming' })
  await r.save('purchase.addLine', {
    id: 'po:line',
    orderId: 'po',
    productId: r.productId,
    productQty: '2',
    productUomId: 'each',
    priceUnit: '300',
  })
  await r.save('purchase.confirmOrder', { id: 'po' })
  const move = (await r.rows('stock_move')).find((row) => row.purchaseLineId === 'po:line')!
  await r.save('stock.saveMoveLine', { id: 'po-line', moveId: move.id, quantity: '2' })
  const done = await r.call('stock.completePicking', { id: move.pickingId, createBackorder: false })
  assert.equal(done.ok, true, JSON.stringify(done))
  const balance = async (accountId: string) => {
    const posted = new Set(
      (await r.rows('account_move')).filter((row) => row.state === 'posted').map((row) => String(row.id)),
    )
    return (await r.rows('account_move_line'))
      .filter((row) => row.accountId === accountId && posted.has(String(row.moveId)))
      .reduce((sum, row) => sum + Number(row.debit) - Number(row.credit), 0)
  }
  assert.equal(await balance('151'), -600)
  const bill = await r.call('purchase.createVendorBill', {
    id: 'bill',
    orderId: 'po',
    journalId: 'purchases',
    expenseAccountId: '151',
    payableAccountId: '3311',
  })
  assert.notEqual(bill.ok, false, JSON.stringify(bill))
  const posted = await r.call('account.postMove', { id: 'bill' })
  assert.notEqual(posted.ok, false, JSON.stringify(posted))
  // The opening's 1000 once and the receipt's 600 once; nothing left on 151 once billed.
  assert.equal(await balance('156'), 1600)
  assert.equal(await balance('151'), 0)
  assert.equal(await balance('3311'), -600)
  assert.equal((await r.call('stock.listValuation', {})).totalValue, '1600')
  const opening = (await r.rows('account_move_line')).filter(
    (row) => row.accountId === '156' && row.moveId === r.batch.moveId,
  )
  assert.equal(opening.length, 1)
})

test('C26 opening refuses mismatches, invalid locations and existing accounting balances', async (t) => {
  const r = await seed(t)
  for (const position of [
    { ...r.positions[0], value: '999' },
    { ...r.positions[0], value: 1000 },
    { ...r.positions[0], locationId: 'wh:supplier' },
  ]) {
    assert.equal((await r.post({ positions: [position] })).ok, false)
    assert.equal((await r.rows('stock_quant')).length, 0)
    assert.equal((await r.rows('stock_opening_inventory')).length, 0)
  }
  assert.equal((await r.call('account.postOpeningBatch', { id: 'batch' })).ok, true)
  assert.equal((await r.post()).ok, false)
  await r.prepare('another')
  assert.equal((await r.post({ batchId: 'another' })).ok, false)
  assert.equal((await r.rows('stock_quant')).length, 0)
  assert.equal((await r.rows('account_move')).filter((row) => row.state === 'posted').length, 1)
})

test('C26 opening refuses existing stock without changing the batch', async (t) => {
  const r = await seed(t)
  await r.save('stock.saveLocation', { id: 'count', name: 'Count', usage: 'inventory' })
  await r.save('stock.adjustInventory', {
    id: 'count',
    productId: r.productId,
    locationId: 'wh:stock',
    inventoryLocationId: 'count',
    productUomId: 'each',
    countedQuantity: '2',
  })
  assert.equal((await r.post()).ok, false)
  assert.equal(
    Number((await r.rows('stock_quant')).find((row) => row.locationId === 'wh:stock')!.quantity),
    2,
  )
  assert.equal((await r.rows('stock_opening_inventory')).length, 0)
  assert.equal((await r.rows('account_opening_batch'))[0]!.state, 'validated')
})

test('C26 concurrent opening calls leave one quantity and one entry; later replay succeeds', async (t) => {
  const r = await seed(t)
  const outcomes = await Promise.all([r.post(), r.post()])
  assert.ok(outcomes.some((row) => row.ok === true))
  assert.equal((await r.post()).ok, true)
  assert.equal((await r.rows('stock_opening_inventory')).length, 1)
  assert.equal((await r.rows('stock_valuation_layer')).length, 1)
  assert.equal(Number((await r.rows('stock_quant'))[0]!.quantity), 4)
  assert.equal((await r.rows('account_move')).filter((row) => row.state === 'posted').length, 1)
  const reversed = await r.call('account.reverseMove', {
    id: r.batch.moveId,
    reversalId: 'undo',
    accountingDate: '2030-01-02',
  })
  assert.equal(reversed.ok, false)
})

test('C26 opening rejects foreign positions and a reader cannot post stock balances', async (t) => {
  const r = await seed(t)
  await r.fixture('stock.saveLocation', { id: 'foreign', name: 'Foreign', usage: 'internal' }, 'other')
  assert.equal((await r.post({ positions: [{ ...r.positions[0], locationId: 'foreign' }] })).ok, false)
  await r.fixture('user.saveRole', { id: 'reader', name: 'Reader' })
  await r.fixture('user.createUser', {
    id: 'reader',
    login: 'reader',
    password: 'test-password',
    name: 'Reader',
    defaultCompanyId: 'acme',
  })
  await r.fixture('user.grantCompany', { id: 'reader-company', userId: 'reader', companyId: 'acme' })
  await r.fixture('user.assignRole', { id: 'reader-role', userId: 'reader', roleId: 'reader' })
  await r.fixture('user.grantFunction', {
    id: 'reader-value',
    roleId: 'reader',
    fnKey: 'stock.listValuation',
  })
  const client = r.app.client.anonymous()
  await client.login({ login: 'reader', password: 'test-password' })
  await assert.rejects(
    () =>
      client.call('stock.postOpeningInventory', {
        batchId: 'batch',
        positions: r.positions,
        expectedRevision: 0,
      }),
    (error: unknown) => (error as { status: number }).status === 403,
  )
  assert.equal((await r.rows('stock_quant')).length, 0)
})

test('C26 ordinary opening posting also rolls back its revision when the period is locked', async (t) => {
  const r = await seed(t)
  await r.save('account.changePeriodLock', {
    id: 'lock',
    scope: 'all',
    through: '2030-01-31',
    reason: 'Close',
  })
  assert.equal((await r.call('account.postOpeningBatch', { id: 'batch', expectedRevision: 0 })).ok, false)
  const batch = (await r.rows('account_opening_batch'))[0]!
  assert.equal(batch.state, 'validated')
  assert.equal(Number(batch.revision), 0)
  assert.equal((await r.rows('account_move'))[0]!.state, 'draft')
})

test('C26 opening combines warehouse positions into one company average and canonical retry', async (t) => {
  const r = await seed(t)
  await r.save('stock.saveLocation', { id: 'second', name: 'Second', usage: 'internal' })
  const positions = [
    { ...r.positions[0], quantity: '2', value: '400' },
    { ...r.positions[0], locationId: 'second', quantity: '2', value: '600' },
  ]
  assert.equal((await r.post({ positions })).ok, true)
  assert.equal((await r.post({ positions: [...positions].reverse() })).ok, true)
  const valuation = (await r.rows('stock_product_valuation'))[0]!
  assert.equal(Number(valuation.quantity), 4)
  assert.equal(Number(valuation.value), 1000)
  assert.equal((await r.rows('stock_valuation_layer')).length, 2)
  assert.equal((await r.rows('stock_quant')).length, 2)
  assert.equal((await r.rows('account_move_line')).filter((row) => row.accountId === '156').length, 1)
})
