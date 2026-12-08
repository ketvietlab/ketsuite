import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { defineModule, type Row } from '@ketvietlab/ketjs'
import account from '../packages/ketsuite/src/modules/account/index.ts'
import { withSaleInvoices } from '../packages/ketsuite/src/modules/sale/invoice/invoice-settlement.ts'
import { setup } from './fixtures/sale/commerce.ts'

async function collected(t: TestContext, options: Parameters<typeof setup>[1] = {}, state = 'sale') {
  const r = await setup(t, options)
  await r.add({ productUomId: 'each', productUomQty: '2', priceUnit: '500' })
  await r.save(state === 'sent' ? 'sale.sendQuotation' : 'sale.confirmOrder', { id: 'order' })
  await r.save('company.saveBranch', { id: 'branch', companyId: 'acme', name: 'Branch', code: 'BR' })
  for (const [id, accountType] of [
    ['cash', 'asset_cash'],
    ['bank', 'asset_cash'],
    ['receivable', 'asset_receivable'],
    ['employee', 'asset_current'],
    ['advance', 'liability_current'],
    ['transit', 'asset_current'],
  ] as const)
    await r.save('account.saveAccount', {
      id,
      code: id,
      name: id,
      accountType,
      reconcile: id === 'receivable' || id === 'employee',
    })
  await r.save('account.saveJournal', {
    id: 'cash',
    name: 'Cash',
    code: 'CSH',
    type: 'cash',
    defaultAccountId: 'cash',
  })
  await r.save('partner.savePartner', { id: 'staff', kind: 'person', name: 'Collector' })
  await r.fixture('user.createUser', {
    id: 'collector',
    login: 'collector',
    password: 'test-password',
    name: 'Collector',
    partnerId: 'staff',
    defaultCompanyId: 'acme',
  })
  await r.fixture('user.grantCompany', { id: 'collector-company', userId: 'collector', companyId: 'acme' })
  const fund = await r.save('sale.saveBranchFund', {
    branchId: 'root:acme',
    journalId: 'cash',
    receivableAccountId: 'receivable',
    employeeAccountId: 'employee',
    advanceAccountId: 'advance',
    transitAccountId: 'transit',
    cashLimit: '1000',
    differenceLimit: '50',
  })
  const collect = (input: Row) =>
    r.call('sale.collectOrderPayment', { orderId: 'order', fundId: fund.id, ...input })
  const workspace = () => r.call('sale.getCollectionWorkspace', { orderId: 'order' })
  const lines = () =>
    r.app.adapter!.all(
      'SELECT "accountId", "debit", "credit", "partnerId" FROM account_move_line ORDER BY id',
    )
  const bank = async () => {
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
      suspenseAccountId: 'employee',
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
  }
  const incoming = async (id: string, amount: string) => {
    await r.save('account.importBankStatement', {
      id,
      bankAccountId: 'bank',
      profileId: 'csv',
      rows: [{ date: '2026-11-04', amount, reference: 'order', externalId: id, state: 'posted' }],
      openingBalance: '0',
      closingBalance: amount,
      sourceChecksum: id,
    })
    const choices = await r.call('sale.getCollectionChoices', {})
    return (choices.transactions as Row[]).find((row) => row.externalId === id)!
  }
  return { ...r, fund, collect, workspace, lines, bank, incoming }
}
const error = (row: Row) => (row.errors as Row[] | undefined)?.[0]?.messageKey

test('collections: employee custody posts immediately; hand-in only moves received cash, shortage stays held', async (t) => {
  const r = await collected(t)
  assert.equal(
    (await r.collect({ id: 'receipt', method: 'employee', custodianId: 'staff', amount: '600' })).ok,
    true,
  )
  assert.deepEqual((await r.workspace()).totals, {
    received: '600',
    pending: '0',
    remaining: '400',
    currency: 'VND',
  })
  const initial = await r.lines()
  assert(
    initial.some(
      (row) => row.accountId === 'employee' && String(row.debit) === '600' && row.partnerId === 'staff',
    ),
  )
  assert(!initial.some((row) => row.accountId === 'cash'))
  await r.save('sale.submitCollectionHandin', {
    id: 'handin',
    fundId: r.fund.id,
    custodianId: 'staff',
    amount: '550',
    reason: 'Missing 50',
    allocations: [{ collectionId: 'receipt', amount: '600' }],
  })
  await r.save('sale.decideCollectionHandin', { id: 'handin', expectedRevision: 0, action: 'approve' })
  const receipt = ((await r.workspace()).rows as Row[])[0]!
  assert.equal(receipt.handedAmount, '550')
  assert.equal(receipt.state, 'held')
  assert((await r.lines()).some((row) => row.accountId === 'cash' && String(row.debit) === '550'))
  await r.save('sale.decideCollectionHandin', {
    id: 'handin',
    expectedRevision: 1,
    action: 'reverse',
    reason: 'Correct amount',
  })
  assert.equal(((await r.workspace()).rows as Row[])[0]!.handedAmount, '0')
})

test('collections: bank declarations reserve COD without posting, match partially and refuse bank reuse', async (t) => {
  const r = await collected(t)
  await r.bank()
  await r.collect({ id: 'pending', method: 'bank', bankAccountId: 'bank', amount: '600', reference: 'order' })
  assert.equal((await r.lines()).length, 0)
  assert.deepEqual((await r.workspace()).totals, {
    received: '0',
    pending: '600',
    remaining: '400',
    currency: 'VND',
  })
  const incoming = await r.incoming('bank-in', '400')
  const match = {
    id: 'match',
    transactionId: incoming.id,
    allocations: [{ collectionId: 'pending', amount: '400' }],
  }
  await r.save('sale.matchCollections', match)
  assert.equal((await r.call('sale.matchCollections', match)).duplicate, true)
  assert.deepEqual((await r.workspace()).totals, {
    received: '400',
    pending: '200',
    remaining: '400',
    currency: 'VND',
  })
  assert.equal(
    error(await r.call('sale.matchCollections', { ...match, id: 'again' })),
    'sale.collection.error.settled',
  )
  assert.equal(
    error(await r.call('sale.withdrawCollection', { id: 'pending', expectedRevision: 1, reason: 'Remove' })),
    'sale.collection.error.settled',
  )
  assert.equal((await r.lines()).length, 2)
})

test('collections: mismatched bank total rolls back every receipt and leaves declaration pending', async (t) => {
  const r = await collected(t)
  await r.bank()
  await r.collect({ id: 'pending', method: 'bank', bankAccountId: 'bank', amount: '600' })
  const incoming = await r.incoming('bank-in', '400')
  assert.equal(
    error(
      await r.call('sale.matchCollections', {
        id: 'bad-match',
        transactionId: incoming.id,
        allocations: [{ collectionId: 'pending', amount: '399' }],
      }),
    ),
    'sale.collection.error.bankTotal',
  )
  assert.equal((await r.lines()).length, 0)
  assert.equal(((await r.workspace()).rows as Row[])[0]!.confirmedAmount, '0')
  await r.save('sale.withdrawCollection', {
    id: 'pending',
    expectedRevision: 0,
    reason: 'Customer used another bank',
  })
  assert.equal(((await r.workspace()).totals as Row).remaining, '1000')
})

test('collections: branch bank deposit passes through transit and reconciles once', async (t) => {
  const r = await collected(t)
  await r.bank()
  await r.collect({ id: 'cash', method: 'cash', amount: '800' })
  await r.save('sale.transferBranchFund', {
    id: 'transfer',
    fundId: r.fund.id,
    bankAccountId: 'bank',
    amount: '500',
  })
  assert.equal(((await r.workspace()).funds as Row[])[0]!.balance, '300')
  const incoming = await r.incoming('bank-deposit', '500')
  await r.save('sale.confirmBranchFundTransfer', { id: 'transfer', transactionId: incoming.id })
  assert.equal(
    (await r.call('sale.confirmBranchFundTransfer', { id: 'transfer', transactionId: incoming.id }))
      .duplicate,
    true,
  )
  const transit = (await r.lines())
    .filter((row) => row.accountId === 'transit')
    .reduce((sum, row) => sum + Number(row.debit) - Number(row.credit), 0)
  assert.equal(transit, 0)
  await r.save('sale.countBranchFund', { id: 'count', fundId: r.fund.id, actualBalance: '300' })
  const count = ((await r.workspace()).counts as Row[])[0]!
  assert.equal(count.state, 'balanced')
})

test('collections: branch scope and legacy receipt entry cannot bypass custody controls', async (t) => {
  const r = await collected(t)
  const inaccessible = await r.fixture('sale.saveBranchFund', {
    branchId: 'branch',
    journalId: 'cash',
    receivableAccountId: 'receivable',
    employeeAccountId: 'employee',
    advanceAccountId: 'advance',
    transitAccountId: 'transit',
    cashLimit: '1000',
    differenceLimit: '50',
  })
  assert.equal(inaccessible.ok, false, 'one physical cash journal cannot back two branch funds')
  assert.equal(
    error(
      await r.call('sale.saveBranchFund', {
        branchId: 'branch',
        journalId: 'cash',
        receivableAccountId: 'receivable',
        employeeAccountId: 'employee',
        advanceAccountId: 'advance',
        transitAccountId: 'transit',
        cashLimit: '1000',
        differenceLimit: '50',
      }),
    ),
    'sale.collection.error.fund',
  )
  assert.equal(
    (
      await r.call('sale.collectDeposit', {
        id: 'legacy',
        orderId: 'order',
        journalId: 'cash',
        receivableAccountId: 'receivable',
        amount: '100',
      })
    ).ok,
    false,
  )
  assert.equal((await r.lines()).length, 0)
})

test('collections: duplicate receipt is safe, reused identity and overcollection are refused atomically', async (t) => {
  const r = await collected(t),
    input = { id: 'cash-receipt', method: 'cash', amount: '700' }
  assert.equal((await r.collect(input)).ok, true)
  assert.equal((await r.collect(input)).duplicate, true)
  assert.equal(error(await r.collect({ ...input, amount: '701' })), 'sale.collection.error.reused')
  assert.equal(
    error(await r.collect({ id: 'excess', method: 'cash', amount: '301' })),
    'sale.collection.error.exceeds',
  )
  assert.equal((await r.lines()).length, 2)
  assert.equal(((await r.workspace()).rows as Row[]).length, 1)
  const invoice = await r.save('account.saveJournal', {
    id: 'sales',
    name: 'Sales',
    code: 'SAL',
    type: 'sale',
  })
  assert.equal(invoice.ok, true)
})

test('collections: hand-in reservations prevent submitting the same held cash twice', async (t) => {
  const r = await collected(t)
  await r.collect({ id: 'held', method: 'employee', custodianId: 'staff', amount: '600' })
  const input = {
    fundId: r.fund.id,
    custodianId: 'staff',
    amount: '600',
    allocations: [{ collectionId: 'held', amount: '600' }],
  }
  await r.save('sale.submitCollectionHandin', { id: 'first', ...input })
  assert.equal(
    error(await r.call('sale.submitCollectionHandin', { id: 'second', ...input })),
    'sale.collection.error.allocation',
  )
  await r.save('sale.decideCollectionHandin', {
    id: 'first',
    expectedRevision: 0,
    action: 'reject',
    reason: 'Wrong day',
  })
  await r.save('sale.submitCollectionHandin', { id: 'second', ...input })
  assert.equal((await r.lines()).length, 2)
})

for (const before of [true, false])
  test(`collections: employee receipt ${before ? 'before' : 'after'} invoice automatically settles receivable`, async (t) => {
    const r = await collected(t)
    await r.save('account.saveAccount', {
      id: 'revenue',
      code: 'revenue',
      name: 'Revenue',
      accountType: 'income',
    })
    await r.save('account.saveJournal', { id: 'sales', name: 'Sales', code: 'SAL', type: 'sale' })
    if (before)
      await r.save('sale.collectOrderPayment', {
        id: 'paid',
        orderId: 'order',
        fundId: r.fund.id,
        method: 'employee',
        custodianId: 'staff',
        amount: '1000',
      })
    await r.save('sale.createInvoice', {
      id: 'invoice',
      orderId: 'order',
      journalId: 'sales',
      revenueAccountId: 'revenue',
      receivableAccountId: 'receivable',
    })
    await r.save('account.postMove', { id: 'invoice' })
    if (!before)
      await r.save('sale.collectOrderPayment', {
        id: 'paid',
        orderId: 'order',
        fundId: r.fund.id,
        method: 'employee',
        custodianId: 'staff',
        amount: '1000',
      })
    const invoice = (
      await r.app.adapter!.all(`SELECT "paymentState" FROM account_move WHERE id = 'invoice'`)
    )[0]!
    assert.equal(invoice.paymentState, 'paid')
  })

test('collections: bank hand-in requires incoming statement, reversal releases it for corrected hand-in', async (t) => {
  const r = await collected(t)
  await r.bank()
  await r.collect({ id: 'held', method: 'employee', custodianId: 'staff', amount: '600' })
  const handin = {
    fundId: r.fund.id,
    custodianId: 'staff',
    bankAccountId: 'bank',
    amount: '600',
    allocations: [{ collectionId: 'held', amount: '600' }],
  }
  await r.save('sale.submitCollectionHandin', { ...handin, id: 'first' })
  assert.equal(
    (await r.call('sale.decideCollectionHandin', { id: 'first', expectedRevision: 0, action: 'approve' })).ok,
    false,
  )
  const incoming = await r.incoming('staff-deposit', '600')
  await r.save('sale.decideCollectionHandin', {
    id: 'first',
    expectedRevision: 0,
    action: 'approve',
    transactionId: incoming.id,
  })
  await r.save('sale.decideCollectionHandin', {
    id: 'first',
    expectedRevision: 1,
    action: 'reverse',
    reason: 'Correct paperwork',
  })
  await r.save('sale.submitCollectionHandin', { ...handin, id: 'corrected' })
  await r.save('sale.decideCollectionHandin', {
    id: 'corrected',
    expectedRevision: 0,
    action: 'approve',
    transactionId: incoming.id,
  })
  assert.equal(((await r.workspace()).rows as Row[])[0]!.handedAmount, '600')
  assert.equal((await r.app.adapter!.all('SELECT id FROM account_bank_reconciliation')).length, 1)
})

test('collections: distinct declarations cannot duplicate the same bank amount and date', async (t) => {
  const r = await collected(t)
  await r.bank()
  await r.collect({ id: 'first', method: 'bank', bankAccountId: 'bank', amount: '300' })
  assert.equal(
    error(await r.collect({ id: 'second', method: 'bank', bankAccountId: 'bank', amount: '300' })),
    'sale.collection.error.duplicateBank',
  )
  await r.save('sale.withdrawCollection', { id: 'first', expectedRevision: 0, reason: 'Wrong reference' })
  assert.equal(
    (await r.collect({ id: 'corrected', method: 'bank', bankAccountId: 'bank', amount: '300' })).ok,
    true,
  )
})

test('collections: POS reads the same branch cash ledger and records cash movements once', async (t) => {
  const r = await collected(t)
  await r.save('account.saveAccount', {
    id: 'revenue',
    code: 'revenue',
    name: 'Revenue',
    accountType: 'income',
  })
  await r.save('account.saveJournal', { id: 'sales', name: 'Sales', code: 'SAL', type: 'sale' })
  await r.save('pos.saveConfig', {
    id: 'till',
    name: 'Counter',
    warehouseId: 'wh',
    salesJournalId: 'sales',
    revenueAccountId: 'revenue',
    receivableAccountId: 'receivable',
  })
  await r.save('pos.bindBranchFund', { configId: 'till', fundId: r.fund.id })
  await r.save('pos.createSession', { id: 'shift', configId: 'till', userId: 'collector', openingCash: '0' })
  await r.save('pos.openSession', { id: 'shift', expectedRevision: 0 })
  await r.collect({ id: 'counter', method: 'cash', amount: '500' })
  assert.equal((await r.call('pos.getSession', { id: 'shift' })).cashRegisterBalanceEnd, '500')
  const movement = {
    id: 'cash-out',
    sessionId: 'shift',
    direction: 'out',
    amount: '100',
    reason: 'Expense',
    counterpartAccountId: 'transit',
    actorId: 'collector',
    expectedRevision: 1,
  }
  await r.save('pos.recordCashMovement', movement)
  await r.save('pos.recordCashMovement', movement)
  assert.equal((await r.call('pos.getSession', { id: 'shift' })).cashRegisterBalanceEnd, '400')
  await r.save('pos.reverseCashMovement', {
    id: 'cash-return',
    sessionId: 'shift',
    movementId: 'cash-out',
    reason: 'Returned',
    actorId: 'collector',
    expectedRevision: 2,
  })
  assert.equal((await r.call('pos.getSession', { id: 'shift' })).cashRegisterBalanceEnd, '500')
})

test('collections: cash-count differences post once; stale count cannot overwrite later cash', async (t) => {
  const r = await collected(t)
  await r.collect({ id: 'cash', method: 'cash', amount: '500' })
  await r.save('sale.countBranchFund', { id: 'count', fundId: r.fund.id, actualBalance: '490' })
  await r.save('sale.approveBranchFundCount', {
    id: 'count',
    fundId: r.fund.id,
    differenceAccountId: 'transit',
  })
  assert.equal(((await r.workspace()).funds as Row[])[0]!.balance, '490')
  assert.equal(
    (
      await r.call('sale.approveBranchFundCount', {
        id: 'count',
        fundId: r.fund.id,
        differenceAccountId: 'transit',
      })
    ).duplicate,
    true,
  )
  await r.save('sale.countBranchFund', { id: 'stale', fundId: r.fund.id, actualBalance: '480' })
  await r.collect({ id: 'more', method: 'cash', amount: '100' })
  assert.equal(
    error(
      await r.call('sale.approveBranchFundCount', {
        id: 'stale',
        fundId: r.fund.id,
        differenceAccountId: 'transit',
      }),
    ),
    'sale.collection.error.changed',
  )
})

test('collections: bank differences use actual money with reason; remaining declaration may be closed', async (t) => {
  const r = await collected(t)
  await r.bank()
  await r.collect({ id: 'pending', method: 'bank', bankAccountId: 'bank', amount: '300' })
  const incoming = await r.incoming('larger', '350')
  const input = {
    id: 'larger-match',
    transactionId: incoming.id,
    allocations: [{ collectionId: 'pending', amount: '350' }],
  }
  assert.equal(error(await r.call('sale.matchCollections', input)), 'sale.collection.error.reason')
  await r.save('sale.matchCollections', { ...input, reason: 'Customer sent 50 more' })
  assert.deepEqual((await r.workspace()).totals, {
    received: '350',
    pending: '0',
    remaining: '650',
    currency: 'VND',
  })
  await r.collect({ id: 'smaller', method: 'bank', bankAccountId: 'bank', amount: '200' })
  const small = await r.incoming('smaller', '190')
  await r.save('sale.matchCollections', {
    id: 'small-match',
    transactionId: small.id,
    allocations: [{ collectionId: 'smaller', amount: '190' }],
  })
  await r.save('sale.closeCollectionDeclaration', {
    id: 'smaller',
    expectedRevision: 1,
    reason: 'Bank fee paid by customer',
  })
  assert.deepEqual((await r.workspace()).totals, {
    received: '540',
    pending: '0',
    remaining: '460',
    currency: 'VND',
  })
})

test('collections: web forms localize, retain invalid values and refuse cross-origin submission', async (t) => {
  const r = await collected(t)
  const cookie = Object.entries(r.app.client.jar.toJSON())
    .map(([key, value]) => `${key}=${value}`)
    .join('; ')
  for (const lang of ['vi', 'en']) {
    const page = await fetch(`${r.app.baseUrl}/admin/sales/collections?lang=${lang}`, { headers: { cookie } })
    assert.equal(page.status, 200)
    const html = await page.text()
    assert.doesNotMatch(html, /sale_backend\.collection\./u)
    assert.match(html, /collections\/collect/u)
    // The document is the frame and the island; the queues arrive through the read.
    assert.match(html, /sale\.collections/u)
    assert.match(html, /collections\/read/u)
    assert.doesNotMatch(html, /Collector|<table/u)
  }
  const body = new URLSearchParams({
    id: 'bad-form',
    expectedRevision: '0',
    orderId: 'order',
    fundId: String(r.fund.id),
    method: 'cash',
    amount: '-15',
    memo: 'Keep my note',
  })
  const url = `${r.app.baseUrl}/admin/sales/collections/collect?lang=en`
  const invalid = await fetch(url, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
    body,
    redirect: 'manual',
  })
  assert.equal(invalid.status, 200)
  const html = await invalid.text()
  assert.match(html, /value="-15"/u)
  assert.match(html, /Keep my note/u)
  assert.match(html, /aria-invalid="true"/u)
  assert.equal((await r.lines()).length, 0)
  const cross = await fetch(url, {
    method: 'POST',
    headers: {
      cookie,
      origin: 'https://untrusted.invalid',
      'content-type': 'application/x-www-form-urlencoded',
    },
    body,
    redirect: 'manual',
  })
  assert.equal(cross.status, 403)
})

test('collections: the workspace read answers the queues, the permissions and the words of the reader', async (t) => {
  const r = await collected(t)
  await r.collect({ id: 'read-receipt', method: 'cash', amount: '100', custodianId: 'staff' })
  const cookie = Object.entries(r.app.client.jar.toJSON())
    .map(([key, value]) => `${key}=${value}`)
    .join('; ')
  const read = async (lang: string, href: string) => {
    const response = await fetch(`${r.app.baseUrl}/admin/sales/collections/read?lang=${lang}`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ href }),
    })
    assert.equal(response.status, 200)
    return ((await response.json()) as { ok: boolean; value: Row }).value
  }
  const answer = await read('en', '/admin/sales/collections?orderId=order&lang=en')
  assert.equal((answer.data as Row).totals && ((answer.data as Row).totals as Row).currency, 'VND')
  assert.equal(answer.permissions && (answer.permissions as Row).collect, true)
  assert.deepEqual((answer.links as Row).inherited, { orderId: 'order' })
  const messages = answer.messages as Record<string, string>
  assert.equal(messages['sale_backend.collection.receivedTotal'], 'Received')
  const vi = await read('vi', '/admin/sales/collections?orderId=order&lang=vi')
  assert.equal((vi.messages as Record<string, string>)['sale_backend.collection.receivedTotal'], 'Đã thu')
  const rejected = await fetch(`${r.app.baseUrl}/admin/sales/collections/read`, { headers: { cookie } })
  assert.equal(rejected.status, 405)
})

test('collections: reversing a bank match restores declarations and prevents direct ledger-only reversal', async (t) => {
  const r = await collected(t)
  await r.bank()
  await r.collect({ id: 'pending', method: 'bank', bankAccountId: 'bank', amount: '400' })
  const incoming = await r.incoming('bank-in', '400')
  const result = await r.save('sale.matchCollections', {
    id: 'match',
    transactionId: incoming.id,
    allocations: [{ collectionId: 'pending', amount: '400' }],
  })
  assert.equal(
    error(
      await r.call('account.reverseMove', {
        id: (result.moveIds as string[])[0],
        reversalId: 'unsafe',
        reason: 'Wrong entry',
      }),
    ),
    'sale.collection.error.useWorkflow',
  )
  await r.save('sale.reverseCollectionBankMatch', { transactionId: incoming.id, reason: 'Wrong allocation' })
  assert.deepEqual((await r.workspace()).totals, {
    received: '0',
    pending: '400',
    remaining: '600',
    currency: 'VND',
  })
  await r.save('sale.matchCollections', {
    id: 'corrected',
    transactionId: incoming.id,
    allocations: [{ collectionId: 'pending', amount: '400' }],
  })
  assert.deepEqual((await r.workspace()).totals, {
    received: '400',
    pending: '0',
    remaining: '600',
    currency: 'VND',
  })
})

test('collections: private proof upload uses multipart form and rejects another collection attachment', async (t) => {
  const r = await collected(t)
  await r.collect({ id: 'proof-receipt', method: 'cash', amount: '100' })
  const cookie = Object.entries(r.app.client.jar.toJSON())
    .map(([key, value]) => `${key}=${value}`)
    .join('; ')
  const url = `${r.app.baseUrl}/admin/sales/collections/proof-receipt/proof?lang=en`
  const screen = await fetch(url, { headers: { cookie } })
  assert.equal(screen.status, 200)
  assert.match(await screen.text(), /enctype="multipart\/form-data"/u)
  const body = new FormData()
  body.set(
    'file',
    new Blob(['%PDF-1.4\nSynthetic receipt\n%%EOF'], { type: 'application/pdf' }),
    'receipt.pdf',
  )
  const uploaded = await fetch(url, { method: 'POST', headers: { cookie }, body, redirect: 'manual' })
  assert.equal(uploaded.status, 303)
  const receipt = await r.call('sale.getCollection', { id: 'proof-receipt' })
  assert.match(String(receipt.proof), /files/u)
  await r.collect({ id: 'other-receipt', method: 'cash', amount: '100' })
  const attachment = (
    await r.app.adapter!.all(`SELECT id FROM storage_attachment WHERE "resId" = 'proof-receipt'`)
  )[0]!
  const refused = await r.call('sale.attachCollectionProof', {
    id: 'other-receipt',
    attachmentId: attachment.id,
  })
  assert.equal(refused.ok, false)
})

test('collections: configured cash-count tolerance posts small differences and holds larger ones', async (t) => {
  const r = await collected(t)
  await r.save('sale.saveBranchFund', {
    branchId: 'root:acme',
    journalId: 'cash',
    receivableAccountId: 'receivable',
    employeeAccountId: 'employee',
    advanceAccountId: 'advance',
    transitAccountId: 'transit',
    cashLimit: '1000',
    differenceLimit: '50',
    differenceAccountId: 'transit',
    expectedRevision: Number(r.fund.revision),
  })
  await r.collect({ id: 'cash', method: 'cash', amount: '500' })
  await r.save('sale.countBranchFund', { id: 'small', fundId: r.fund.id, actualBalance: '480' })
  assert.equal(((await r.workspace()).funds as Row[])[0]!.balance, '480')
  await r.save('sale.countBranchFund', { id: 'large', fundId: r.fund.id, actualBalance: '400' })
  assert.equal(((await r.workspace()).funds as Row[])[0]!.balance, '480')
})

test('collections: equal bank installments use separate references, including trimmed duplicate detection', async (t) => {
  const r = await collected(t)
  await r.bank()
  const input = { method: 'bank', bankAccountId: 'bank', amount: '300' }
  assert.equal((await r.collect({ ...input, id: 'one', reference: 'TRANSFER-1' })).ok, true)
  assert.equal((await r.collect({ ...input, id: 'two', reference: 'TRANSFER-2' })).ok, true)
  assert.equal(
    error(await r.collect({ ...input, id: 'duplicate', reference: ' TRANSFER-2 ' })),
    'sale.collection.error.duplicateBank',
  )
})

test('collections: PostgreSQL contenders wait for the company gate and both commit', {
  skip: !process.env.KET_COMMERCE_PG,
}, async (t) => {
  const r = await collected(t)
  await r.collect({ id: 'warm-lock', method: 'cash', amount: '1' })
  const adapter = r.app.adapter!
  let release!: () => void
  let locked!: () => void
  const held = new Promise<void>((resolve) => {
    locked = resolve
  })
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const holder = adapter.tx(async (tx) => {
    await tx.run('UPDATE sale_collection_lock SET revision = revision WHERE id = $1', ['acme:collections'])
    locked()
    await gate
  })
  await held
  const pending = ['first', 'second'].map((id) => r.collect({ id, method: 'cash', amount: '100' }))
  let waiting = 0
  try {
    // Observe both real connections waiting on the held row, rather than rely on a sleep race.
    const deadline = Date.now() + 5000
    while (Date.now() < deadline) {
      const rows = await adapter.all(
        "SELECT count(*) AS count FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%sale_collection_lock%'",
      )
      waiting = Number(rows[0]!.count)
      if (waiting >= 2) break
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
  } finally {
    release()
    await holder
  }
  const results = await Promise.all(pending)
  assert.equal(waiting, 2, 'both commands reached the contested company gate')
  assert.deepEqual(
    results.map((result) => result.ok),
    [true, true],
    JSON.stringify(results),
  )
  assert.equal(((await r.workspace()).totals as Row).received, '201')
})

test('collections: invoice posting and automatic settlement roll back together; retry succeeds', async (t) => {
  const r = await collected(t)
  await r.save('account.saveAccount', {
    id: 'revenue',
    code: 'revenue',
    name: 'Revenue',
    accountType: 'income',
  })
  await r.save('account.saveJournal', { id: 'sales', name: 'Sales', code: 'SAL', type: 'sale' })
  await r.collect({ id: 'paid', method: 'employee', custodianId: 'staff', amount: '1000' })
  await r.save('sale.createInvoice', {
    id: 'invoice',
    orderId: 'order',
    journalId: 'sales',
    revenueAccountId: 'revenue',
    receivableAccountId: 'receivable',
  })
  const adapter = r.app.adapter!
  // Inject a storage failure after posting, at the first automatic reconciliation write.
  if (process.env.KET_COMMERCE_PG) {
    await adapter.exec(
      "CREATE FUNCTION reject_collection_apply() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'settlement failure'; END $$",
    )
    await adapter.exec(
      "CREATE TRIGGER fail_collection_apply BEFORE INSERT ON account_partial_reconcile FOR EACH ROW WHEN (NEW.id LIKE 'collection-apply:%') EXECUTE FUNCTION reject_collection_apply()",
    )
  } else {
    await adapter.exec(
      "CREATE TRIGGER fail_collection_apply BEFORE INSERT ON account_partial_reconcile WHEN NEW.id LIKE 'collection-apply:%' BEGIN SELECT RAISE(ABORT, 'settlement failure'); END",
    )
  }
  await assert.rejects(
    () => r.call('account.postMove', { id: 'invoice' }),
    /settlement failure|500|internal/i,
  )
  const invoice = (await adapter.all("SELECT state, revision FROM account_move WHERE id = 'invoice'"))[0]!
  assert.equal(invoice.state, 'draft')
  assert.equal(Number(invoice.revision), 0)
  assert.equal((await adapter.all('SELECT id FROM account_partial_reconcile')).length, 0)
  await adapter.exec(
    process.env.KET_COMMERCE_PG
      ? 'DROP TRIGGER fail_collection_apply ON account_partial_reconcile'
      : 'DROP TRIGGER fail_collection_apply',
  )
  await r.save('account.postMove', { id: 'invoice' })
  assert.equal(
    (await adapter.all('SELECT state, "paymentState" FROM account_move WHERE id = \'invoice\''))[0]!
      .paymentState,
    'paid',
  )
})

test('collections: settlement reads only this order ledger, not unrelated journal items', async (t) => {
  const r = await collected(t)
  await r.collect({ id: 'first', method: 'employee', custodianId: 'staff', amount: '100' })
  await r.save('account.saveAccount', {
    id: 'revenue',
    code: 'revenue',
    name: 'Revenue',
    accountType: 'income',
  })
  await r.save('account.saveJournal', { id: 'sales', name: 'Sales', code: 'SAL', type: 'sale' })
  await r.save('sale.createInvoice', {
    id: 'invoice',
    orderId: 'order',
    journalId: 'sales',
    revenueAccountId: 'revenue',
    receivableAccountId: 'receivable',
  })
  await r.save('account.postMove', { id: 'invoice' })
  await r.save('account.createMove', { id: 'unrelated', journalId: 'cash' })
  const adapter = r.app.adapter!
  for (let i = 0; i < 100; i++)
    await adapter.run(
      `INSERT INTO account_move_line (id, "companyId", "moveId", "accountId", name, quantity, "priceUnit", discount, debit, credit, balance, "amountResidual", reconciled, sequence)
      SELECT ${process.env.KET_COMMERCE_PG ? '$1' : '?'}, "companyId", 'unrelated', "accountId", name, quantity, "priceUnit", discount, debit, credit, balance, "amountResidual", reconciled, sequence FROM account_move_line LIMIT 1`,
      [`noise-${i}`],
    )
  const transaction = adapter.tx.bind(adapter)
  let readCount = 0
  const unrelatedReads: string[] = []
  adapter.tx = (body) =>
    transaction((tx) =>
      body({
        ...tx,
        all: async (sql, params) => {
          const rows = await tx.all(sql, params)
          readCount++
          if (rows.some((row) => row.moveId === 'unrelated' || row.id === 'unrelated'))
            unrelatedReads.push(sql)
          return rows
        },
      }),
    )
  try {
    assert.equal(
      (await r.collect({ id: 'second', method: 'employee', custodianId: 'staff', amount: '100' })).ok,
      true,
    )
  } finally {
    adapter.tx = transaction
  }
  assert.ok(readCount > 0, 'observed queries on the command transaction')
  assert.deepEqual(unrelatedReads, [], 'no unrelated ledger rows reached settlement')
  const invoice = (await adapter.all('SELECT "paymentState" FROM account_move WHERE id = \'invoice\''))[0]!
  assert.equal(invoice.paymentState, 'partial')
})

async function draftCollectionInvoice(r: Awaited<ReturnType<typeof collected>>) {
  await r.save('account.saveAccount', {
    id: 'revenue',
    code: 'revenue',
    name: 'Revenue',
    accountType: 'income',
  })
  await r.save('account.saveJournal', { id: 'sales', name: 'Sales', code: 'SAL', type: 'sale' })
  await r.save('sale.createInvoice', {
    id: 'invoice',
    orderId: 'order',
    journalId: 'sales',
    revenueAccountId: 'revenue',
    receivableAccountId: 'receivable',
  })
}

/** A held gate must not be released until the unrelated command has finished. */
async function whileCollectionGateHeld(r: Awaited<ReturnType<typeof collected>>, body: () => Promise<void>) {
  const adapter = r.app.adapter!
  let release!: () => void
  let locked!: () => void
  const held = new Promise<void>((resolve) => {
    locked = resolve
  })
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const holder = adapter.tx(async (tx) => {
    await tx.run('UPDATE sale_collection_lock SET revision = revision WHERE id = $1', ['acme:collections'])
    locked()
    await gate
  })
  await held
  let timer: ReturnType<typeof setTimeout> | undefined
  const pending = body()
  try {
    await Promise.race([
      pending,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('unrelated command waited for collection gate')), 5000)
      }),
    ])
  } finally {
    clearTimeout(timer)
    release()
    await holder
    await pending
  }
}

test('collections: PostgreSQL unrelated accounting lifecycles and ownership refusal bypass a held gate', {
  skip: !process.env.KET_COMMERCE_PG,
}, async (t) => {
  const r = await collected(t)
  await r.collect({ id: 'owned', method: 'cash', amount: '1' })
  await r.save('account.saveJournal', { id: 'misc', name: 'Misc', code: 'MISC', type: 'general' })
  for (const id of ['post', 'cancel', 'reverse']) {
    await r.save('account.createMove', { id, journalId: 'misc' })
    await r.save('account.addMoveLine', {
      id: `${id}:debit`,
      name: 'Debit',
      moveId: id,
      accountId: 'cash',
      debit: '10',
      expectedRevision: 0,
    })
    await r.save('account.addMoveLine', {
      id: `${id}:credit`,
      name: 'Credit',
      moveId: id,
      accountId: 'employee',
      credit: '10',
      expectedRevision: 1,
    })
  }
  await r.save('account.postMove', { id: 'reverse' })
  await r.bank()
  const incoming = await r.incoming('unrelated-bank', '10')
  await r.save('account.createMove', { id: 'open', journalId: 'misc' })
  await r.save('account.addMoveLine', {
    id: 'open:debit',
    name: 'Receivable',
    moveId: 'open',
    accountId: 'receivable',
    partnerId: 'buyer',
    debit: '10',
    expectedRevision: 0,
  })
  await r.save('account.addMoveLine', {
    id: 'open:credit',
    name: 'Counterpart',
    moveId: 'open',
    accountId: 'employee',
    credit: '10',
    expectedRevision: 1,
  })
  await r.save('account.postMove', { id: 'open' })
  await r.save('account.postBankReconciliation', {
    id: 'bank-match',
    transactionId: incoming.id,
    allocations: [{ moveLineId: 'open:debit', amount: '10' }],
  })
  const owned = (await r.app.adapter!.all('SELECT id FROM account_move WHERE "collectionOwned" = true'))[0]!
  await whileCollectionGateHeld(r, async () => {
    assert.equal((await r.call('account.postMove', { id: 'post' })).ok, true)
    assert.equal((await r.call('account.cancelMove', { id: 'cancel' })).ok, true)
    assert.equal(
      (await r.call('account.reverseMove', { id: 'reverse', reversalId: 'reversed', journalId: 'misc' })).ok,
      true,
    )
    assert.equal(
      error(
        await r.call('account.reverseMove', { id: owned.id, reversalId: 'forbidden', journalId: 'misc' }),
      ),
      'sale.collection.error.useWorkflow',
    )
    assert.equal(
      (
        await r.call('account.undoBankReconciliation', {
          id: 'bank-match',
          reversalId: 'bank-undo',
          reason: 'Correct match',
        })
      ).ok,
      true,
    )
  })
})

test('collections: PostgreSQL sales invoice without a company fund bypasses a held gate', {
  skip: !process.env.KET_COMMERCE_PG,
}, async (t) => {
  const r = await collected(t)
  await draftCollectionInvoice(r)
  await r.app.adapter!.exec('DELETE FROM sale_branch_fund')
  await whileCollectionGateHeld(r, async () => {
    assert.equal((await r.call('account.postMove', { id: 'invoice' })).ok, true)
  })
  assert.equal((await r.app.adapter!.all('SELECT id FROM account_partial_reconcile')).length, 0)
})

test('collections: fund enabled after preflight rolls back unlocked accounting and retries with the gate', async (t) => {
  const r = await collected(t)
  await draftCollectionInvoice(r)
  const adapter = r.app.adapter!
  await adapter.exec('DELETE FROM sale_branch_fund')
  const transaction = adapter.tx.bind(adapter)
  let attempts = 0
  let enabled = false
  const writes: string[] = []
  adapter.tx = async (body) => {
    if (!enabled) {
      enabled = true
      // The postMove preflight has already seen no fund. This concurrent command
      // commits before its transaction starts; do not intercept the setup command.
      adapter.tx = transaction
      await r.save('sale.saveBranchFund', {
        branchId: 'root:acme',
        journalId: 'cash',
        receivableAccountId: 'receivable',
        employeeAccountId: 'employee',
        advanceAccountId: 'advance',
        transitAccountId: 'transit',
        cashLimit: '1000',
        differenceLimit: '50',
      })
      adapter.tx = intercepted
    }
    attempts++
    return transaction((tx) =>
      body({
        ...tx,
        run: async (sql, params) => {
          writes.push(sql)
          return tx.run(sql, params)
        },
      }),
    )
  }
  const intercepted = adapter.tx
  try {
    assert.equal((await r.call('account.postMove', { id: 'invoice' })).ok, true)
  } finally {
    adapter.tx = transaction
  }
  assert.equal(attempts, 2, 'unlocked attempt rolled back before the locked retry')
  assert(
    writes.some((sql) => /UPDATE.*sale_collection_lock/i.test(sql)),
    'retry acquired the collection gate',
  )
  const invoice = (await adapter.all("SELECT state, revision FROM account_move WHERE id = 'invoice'"))[0]!
  assert.equal(invoice.state, 'posted')
  assert.equal(Number(invoice.revision), 1, 'only one posting survived')
})

test('collections: correction rechecks ownership when a collection entry appears after preflight', async (t) => {
  const r = await collected(t)
  const adapter = r.app.adapter!
  const transaction = adapter.tx.bind(adapter)
  let created = false
  adapter.tx = async (body) => {
    adapter.tx = transaction
    assert.equal((await r.collect({ id: 'concurrent', method: 'cash', amount: '10' })).ok, true)
    created = true
    return transaction(body)
  }
  try {
    assert.equal(
      error(
        await r.call('account.reverseMove', {
          id: 'collection:concurrent:move',
          reversalId: 'forbidden',
          journalId: 'cash',
        }),
      ),
      'sale.collection.error.useWorkflow',
    )
  } finally {
    adapter.tx = transaction
  }
  assert.equal(created, true)
  assert.equal(
    (await adapter.all("SELECT state FROM account_move WHERE id = 'collection:concurrent:move'"))[0]!.state,
    'posted',
  )
  assert.equal((await adapter.all("SELECT id FROM account_move WHERE id = 'forbidden'")).length, 0)
})

async function salesBankMatch(t: TestContext, options: Parameters<typeof setup>[1] = {}) {
  const r = await collected(t, options)
  await draftCollectionInvoice(r)
  await r.save('account.postMove', { id: 'invoice' })
  await r.bank()
  const incoming = await r.incoming('sales-bank', '400')
  await r.save('account.postBankReconciliation', {
    id: 'sales-match',
    transactionId: incoming.id,
    allocations: [{ moveLineId: 'invoice:counterpart', amount: '400' }],
  })
  const undo = () =>
    r.call('account.undoBankReconciliation', {
      id: 'sales-match',
      reversalId: 'sales-undo',
      reason: 'Correct bank allocation',
    })
  const residual = async () =>
    String(
      (
        await r.app.adapter!.all(
          'SELECT "amountResidual" FROM account_move_line WHERE id = \'invoice:counterpart\'',
        )
      )[0]!.amountResidual,
    )
  assert.equal(await residual(), '600')
  return { ...r, undo, residual }
}

async function collectionWaiters(
  adapter: NonNullable<Awaited<ReturnType<typeof collected>>['app']['adapter']>,
) {
  const rows = await adapter.all(
    "SELECT count(*) AS count FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%sale_collection_lock%'",
  )
  return Number(rows[0]!.count)
}

test('collections: PostgreSQL bank undo linked to a sales invoice waits for the collection gate', {
  skip: !process.env.KET_COMMERCE_PG,
}, async (t) => {
  const r = await salesBankMatch(t)
  const adapter = r.app.adapter!
  let release!: () => void
  let locked!: () => void
  const held = new Promise<void>((resolve) => {
    locked = resolve
  })
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const holder = adapter.tx(async (tx) => {
    await tx.run('UPDATE sale_collection_lock SET revision = revision WHERE id = $1', ['acme:collections'])
    locked()
    await gate
  })
  await held
  let finished = false
  const pending = r.undo().finally(() => {
    finished = true
  })
  let waiting = 0
  try {
    const deadline = Date.now() + 5000
    while (!finished && Date.now() < deadline) {
      waiting = await collectionWaiters(adapter)
      if (waiting) break
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    assert.equal(waiting, 1, 'ordinary bank undo must acquire the sales collection gate')
    assert.equal(await r.residual(), '600', 'undo has not modified residual while gate is held')
  } finally {
    release()
    await holder
    await pending
  }
  assert.equal((await pending).ok, true)
  assert.equal(await r.residual(), '1000')
})

test('collections: PostgreSQL bank undo cannot overwrite a concurrent collection residual', {
  skip: !process.env.KET_COMMERCE_PG,
}, async (t) => {
  const r = await salesBankMatch(t)
  const adapter = r.app.adapter!
  const transaction = adapter.tx.bind(adapter)
  let resume!: () => void
  let read!: () => void
  const paused = new Promise<void>((resolve) => {
    read = resolve
  })
  const gate = new Promise<void>((resolve) => {
    resume = resolve
  })
  let intercepted = false
  adapter.tx = (body) =>
    transaction((tx) =>
      body({
        ...tx,
        all: async (sql, params) => {
          const rows = await tx.all(sql, params)
          // Pause exactly the undo handler's single-line read, after it has read 600,
          // not the batched scope lookups that run before the accounting stage.
          if (
            !intercepted &&
            params?.includes('invoice:counterpart') &&
            !/"id"\s+IN\s*\(/i.test(sql) &&
            rows.some((row) => row.id === 'invoice:counterpart' && String(row.amountResidual) === '600')
          ) {
            intercepted = true
            read()
            await gate
          }
          return rows
        },
      }),
    )
  const undo = r.undo()
  let timer: ReturnType<typeof setTimeout> | undefined
  let receipt: Promise<Row> | undefined
  let waiting = 0
  try {
    await Promise.race([
      paused,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('undo residual read was not observed')), 5000)
      }),
    ])
    clearTimeout(timer)
    let collected = false
    receipt = r.collect({ id: 'concurrent-bank-undo', method: 'cash', amount: '200' }).finally(() => {
      collected = true
    })
    const deadline = Date.now() + 5000
    while (!collected && Date.now() < deadline) {
      waiting = await collectionWaiters(adapter)
      if (waiting) break
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
  } finally {
    clearTimeout(timer)
    resume()
    await undo
    if (receipt) await receipt
    adapter.tx = transaction
  }
  assert.equal((await undo).ok, true)
  assert.equal((await receipt!).ok, true)
  assert.equal(await r.residual(), '800', '1000 invoice minus the remaining 200 collection')
  assert.equal(waiting, 1, 'collection waited while undo held its residual snapshot')
})

test('collections: bank undo and its sales settlement roll back together', async (t) => {
  const r = await salesBankMatch(t)
  assert.equal((await r.collect({ id: 'excess', method: 'cash', amount: '800' })).ok, true)
  assert.equal(await r.residual(), '0')
  const adapter = r.app.adapter!
  if (process.env.KET_COMMERCE_PG) {
    await adapter.exec(
      "CREATE FUNCTION reject_bank_undo_apply() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'bank undo settlement failure'; END $$",
    )
    await adapter.exec(
      "CREATE TRIGGER fail_bank_undo_apply BEFORE INSERT ON account_partial_reconcile FOR EACH ROW WHEN (NEW.id LIKE 'collection-apply:%') EXECUTE FUNCTION reject_bank_undo_apply()",
    )
  } else {
    await adapter.exec(
      "CREATE TRIGGER fail_bank_undo_apply BEFORE INSERT ON account_partial_reconcile WHEN NEW.id LIKE 'collection-apply:%' BEGIN SELECT RAISE(ABORT, 'bank undo settlement failure'); END",
    )
  }
  await assert.rejects(r.undo, /bank undo settlement failure|500|internal/i)
  assert.equal(await r.residual(), '0')
  assert.equal(
    (await adapter.all("SELECT state FROM account_bank_reconciliation WHERE id = 'sales-match'"))[0]!.state,
    'posted',
  )
  assert.equal(
    (await adapter.all("SELECT state FROM account_partial_reconcile WHERE id = 'sales-match:partial:1'"))[0]!
      .state,
    'active',
  )
  assert.equal((await adapter.all("SELECT id FROM account_move WHERE id = 'sales-undo'")).length, 0)
  await adapter.exec(
    process.env.KET_COMMERCE_PG
      ? 'DROP TRIGGER fail_bank_undo_apply ON account_partial_reconcile'
      : 'DROP TRIGGER fail_bank_undo_apply',
  )
  assert.equal((await r.undo()).ok, true)
  assert.equal(await r.residual(), '200')
})

for (const operation of ['postMove', 'cancelMove', 'reverseMove', 'undoBankReconciliation'] as const) {
  test(`collections: ${operation} stage refusals roll back all accounting writes`, async (t) => {
    const spec = account.functions[operation]!
    const refusal = { ok: false, errors: [{ field: 'id', messageKey: 'stage-contract-refused' }] }
    let completed = 0
    const probe = defineModule({
      name: 'accounting_stage_probe',
      depends: ['account', 'sale'],
      functions: {
        run: withSaleInvoices(
          {
            ...spec,
            input: { ...spec.input, outcome: 'text' },
            handler: async (ctx, args) => {
              // Execute the real lifecycle first, so a refusal cannot pass by failing
              // validation before any writes. The wrapper must unwind every stage.
              const result = (await spec.handler(ctx, args)) as Row
              assert.equal(result.ok, true, JSON.stringify(result))
              completed++
              if (args.outcome === 'refused') return refusal
              if (args.outcome === 'thrown') throw new Error('stage contract failure')
              if (args.outcome === 'ignored-refusal') {
                await ctx.tx(async () => refusal)
                return result
              }
              try {
                await ctx.tx(async () => {
                  throw new Error('stage contract failure')
                })
              } catch (error) {
                if (args.outcome === 'translated') return refusal
                if (args.outcome !== 'ignored-error') throw error
              }
              return result
            },
          },
          operation,
        ),
      },
    })
    const options = {
      probe: {
        modules: [probe],
        permissions: {
          accounting_stage_probe: {
            posture: 'internal/headless' as const,
            owner: 'accounting_stage_probe',
            bundles: {},
            functions: {},
            exemptions: {
              'accounting_stage_probe.run': {
                reason: 'internal-route' as const,
                authority: 'test of the accounting stage transaction contract',
              },
            },
          },
        },
      },
    }
    const r =
      operation === 'undoBankReconciliation' ? await salesBankMatch(t, options) : await collected(t, options)
    if (operation !== 'undoBankReconciliation') {
      await draftCollectionInvoice(r)
      if (operation === 'reverseMove') await r.save('account.postMove', { id: 'invoice' })
    }
    const args =
      operation === 'undoBankReconciliation'
        ? { id: 'sales-match', reversalId: 'stage-undo', reason: 'Stage contract test' }
        : operation === 'reverseMove'
          ? { id: 'invoice', reversalId: 'stage-reverse' }
          : { id: 'invoice' }
    const snapshot = async () => {
      const result: Record<string, Row[]> = {}
      for (const table of [
        'account_move',
        'account_move_line',
        'account_journal',
        'account_partial_reconcile',
        'account_bank_reconciliation',
        'account_bank_transaction',
        'account_audit_event',
        'account_period_policy',
        'sale_order',
        'sale_order_line',
        'sale_collection_lock',
      ])
        result[table] = await r.app.adapter!.all(`SELECT * FROM "${table}" ORDER BY id`)
      return result
    }
    const before = await snapshot()
    for (const outcome of ['refused', 'thrown', 'translated', 'ignored-error', 'ignored-refusal']) {
      const count = completed
      const run = () => r.call('accounting_stage_probe.run', { ...args, outcome })
      if (outcome === 'thrown' || outcome === 'ignored-error')
        await assert.rejects(run, /stage contract failure|500|internal/i)
      else assert.deepEqual(await run(), refusal)
      assert.equal(completed, count + 1, `${outcome} reached the post-write failure`)
      assert.deepEqual(await snapshot(), before, `${operation}/${outcome} leaked partial writes`)
    }
    assert.equal((await r.call(`account.${operation}`, args)).ok, true)
    const committed = await snapshot()
    assert.notDeepEqual(committed.account_move, before.account_move)
    assert.equal((await r.call(`account.${operation}`, args)).ok, true)
    assert.deepEqual(await snapshot(), committed, 'retry preserves idempotency')
  })
}

// #2340: complete bank-to-invoice paths, including a sent quotation.
for (const phase of ['sent', 'sale', 'invoiced']) {
  test(`collections regression CK1/CK2: bank match ${phase} settles invoice once`, async (t) => {
    const r = await collected(t, {}, phase === 'sent' ? 'sent' : 'sale')
    await r.bank()
    if (phase === 'invoiced') {
      await draftCollectionInvoice(r)
      await r.save('account.postMove', { id: 'invoice' })
    }
    const declaration = { id: 'bank-paid', method: 'bank', bankAccountId: 'bank', amount: '1000' }
    assert.equal((await r.collect(declaration)).ok, true)
    const before = await r.lines()
    assert.equal((await r.collect(declaration)).duplicate, true)
    assert.deepEqual(await r.lines(), before)
    assert.deepEqual((await r.workspace()).totals, {
      received: '0',
      pending: '1000',
      remaining: '0',
      currency: 'VND',
    })
    const incoming = await r.incoming('full-payment', '1000')
    const match = {
      id: 'full-match',
      transactionId: incoming.id,
      allocations: [{ collectionId: 'bank-paid', amount: '1000' }],
    }
    await r.save('sale.matchCollections', match)
    const matched = await r.lines()
    assert.equal((await r.call('sale.matchCollections', match)).duplicate, true)
    assert.deepEqual(await r.lines(), matched)
    if (phase === 'sent') await r.save('sale.confirmOrder', { id: 'order' })
    if (phase !== 'invoiced') {
      await draftCollectionInvoice(r)
      await r.save('account.postMove', { id: 'invoice' })
    }
    const invoice = (await r.app.adapter!.all("SELECT * FROM account_move WHERE id = 'invoice'"))[0]!
    assert.equal(invoice.paymentState, 'paid')
    const lines = await r.lines()
    const balance = (id: string) =>
      lines
        .filter((row) => row.accountId === id)
        .reduce((sum, row) => sum + Number(row.debit) - Number(row.credit), 0)
    assert.equal(balance('bank'), 1000)
    assert.equal(balance('receivable'), 0)
    assert.deepEqual((await r.workspace()).totals, {
      received: '1000',
      pending: '0',
      remaining: '0',
      currency: 'VND',
    })
    assert.equal((await r.collect({ id: 'double', method: 'cash', amount: '1' })).ok, false)
    assert.deepEqual(await r.lines(), lines)
  })
}

test('collections regression TM2/TM3: multiple orders hand in together, excess requires reason and retry is inert', async (t) => {
  const r = await collected(t)
  await r.save('sale.createOrder', { id: 'second', partnerId: 'buyer', warehouseId: 'wh' })
  await r.add({
    id: 'second-line',
    orderId: 'second',
    productUomId: 'each',
    productUomQty: '1',
    priceUnit: '500',
  })
  await r.save('sale.confirmOrder', { id: 'second' })
  await r.collect({ id: 'one', method: 'employee', custodianId: 'staff', amount: '400' })
  await r.collect({ id: 'two', orderId: 'second', method: 'employee', custodianId: 'staff', amount: '300' })
  const input = {
    id: 'combined',
    fundId: r.fund.id,
    custodianId: 'staff',
    amount: '720',
    allocations: [
      { collectionId: 'one', amount: '400' },
      { collectionId: 'two', amount: '300' },
    ],
  }
  const before = await r.lines()
  assert.equal(error(await r.call('sale.submitCollectionHandin', input)), 'sale.collection.error.reason')
  assert.deepEqual(await r.lines(), before)
  await r.save('sale.submitCollectionHandin', { ...input, reason: 'Counted excess 20' })
  const approve = { id: 'combined', expectedRevision: 0, action: 'approve' }
  await r.save('sale.decideCollectionHandin', approve)
  const received = await r.lines()
  assert.equal((await r.call('sale.decideCollectionHandin', approve)).duplicate, true)
  assert.deepEqual(await r.lines(), received)
  const balance = (id: string) =>
    received
      .filter((row) => row.accountId === id)
      .reduce((sum, row) => sum + Number(row.debit) - Number(row.credit), 0)
  assert.equal(balance('cash'), 720)
  assert.equal(
    balance('employee'),
    -20,
    'excess remains a credit to the employee, not additional customer payment',
  )
  for (const [orderId, amount] of [
    ['order', '400'],
    ['second', '300'],
  ]) {
    const workspace = await r.call('sale.getCollectionWorkspace', { orderId })
    const row = (workspace.rows as Row[])[0]!
    assert.equal(row.handedAmount, amount)
    assert.equal(row.state, 'handed')
    assert.equal((workspace.totals as Row).received, amount)
  }
})

test('collections regression CK8: bank choices and collection reject other-company accounts without posting', async (t) => {
  const r = await collected(t)
  await r.bank()
  const foreign = async (fn: string, input: Row) => {
    const result = await r.fixture(fn, input, 'other')
    assert.notEqual(result.ok, false, JSON.stringify(result))
  }
  for (const id of ['foreign-cash', 'foreign-clearing', 'foreign-suspense'])
    await foreign('account.saveAccount', {
      id,
      code: id.replaceAll('-', '.'),
      name: id,
      accountType: 'asset_cash',
    })
  await foreign('account.saveJournal', {
    id: 'foreign-journal',
    name: 'Other bank',
    code: 'OTH',
    type: 'bank',
    defaultAccountId: 'foreign-cash',
  })
  await foreign('account.saveBankAccount', {
    id: 'foreign-bank',
    name: 'Other company bank',
    journalId: 'foreign-journal',
    liquidityAccountId: 'foreign-cash',
    clearingAccountId: 'foreign-clearing',
    suspenseAccountId: 'foreign-suspense',
    currency: 'VND',
  })
  const choices = await r.call('sale.getCollectionChoices', {})
  assert.deepEqual(
    (choices.banks as Row[]).map((row) => row.id),
    ['bank'],
  )
  const before = await r.lines()
  for (let retry = 0; retry < 2; retry++) {
    assert.equal(
      (await r.collect({ id: 'outside', method: 'bank', bankAccountId: 'foreign-bank', amount: '100' })).ok,
      false,
    )
    assert.deepEqual(await r.lines(), before)
    assert.deepEqual((await r.workspace()).totals, {
      received: '0',
      pending: '0',
      remaining: '1000',
      currency: 'VND',
    })
  }
  const own = { id: 'inside', method: 'bank', bankAccountId: 'bank', amount: '100' }
  assert.equal((await r.collect(own)).ok, true)
  assert.equal((await r.collect(own)).duplicate, true)
  assert.deepEqual(await r.lines(), before)
  assert.equal(((await r.workspace()).totals as Row).pending, '100')
})

test('collections Account T16: one bank transaction settles two orders atomically and retry is inert', async (t) => {
  const r = await collected(t)
  await r.bank()
  await r.save('sale.createOrder', { id: 'second', partnerId: 'buyer', warehouseId: 'wh' })
  await r.add({
    id: 'second-line',
    orderId: 'second',
    productUomId: 'each',
    productUomQty: '1',
    priceUnit: '500',
  })
  await r.save('sale.confirmOrder', { id: 'second' })
  await r.collect({ id: 'one', method: 'bank', bankAccountId: 'bank', amount: '400', reference: 'one' })
  await r.collect({
    id: 'two',
    orderId: 'second',
    method: 'bank',
    bankAccountId: 'bank',
    amount: '300',
    reference: 'two',
  })
  const transaction = await r.incoming('combined', '700')
  const input = {
    id: 'combined-match',
    transactionId: transaction.id,
    allocations: [
      { collectionId: 'one', amount: '400' },
      { collectionId: 'two', amount: '300' },
    ],
  }
  const before = await r.lines()
  assert.equal(
    error(
      await r.call('sale.matchCollections', {
        ...input,
        allocations: [input.allocations[0], { collectionId: 'two', amount: '299' }],
      }),
    ),
    'sale.collection.error.bankTotal',
  )
  assert.deepEqual(await r.lines(), before)
  await r.save('sale.matchCollections', input)
  assert.deepEqual((await r.workspace()).totals, {
    received: '400',
    pending: '0',
    remaining: '600',
    currency: 'VND',
  })
  assert.deepEqual((await r.call('sale.getCollectionWorkspace', { orderId: 'second' })).totals, {
    received: '300',
    pending: '0',
    remaining: '200',
    currency: 'VND',
  })
  const posted = await r.lines()
  assert.equal((await r.call('sale.matchCollections', input)).duplicate, true)
  assert.deepEqual(await r.lines(), posted)
})

test('collections Account T16: overdue queue includes old held and pending money but excludes received cash', async (t) => {
  const r = await collected(t)
  await r.bank()
  const date = '2026-01-01'
  await r.collect({ id: 'held-old', method: 'employee', custodianId: 'staff', amount: '200', date })
  await r.collect({ id: 'pending-old', method: 'bank', bankAccountId: 'bank', amount: '300', date })
  await r.collect({ id: 'cash-old', method: 'cash', amount: '100', date })
  const workspace = await r.workspace()
  const overdue = workspace.overdue as Row[]
  assert.deepEqual(overdue.map((row) => row.id).sort(), ['held-old', 'pending-old'])
  assert.ok(overdue.every((row) => Number(row.ageDays) > 0))
  assert.deepEqual(workspace.totals, { received: '300', pending: '300', remaining: '400', currency: 'VND' })
})
