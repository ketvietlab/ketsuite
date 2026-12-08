import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { Row } from '@ketvietlab/ketjs'
import { setup } from './fixtures/sale/commerce.ts'

const error = (row: Row) => (row.errors as Row[] | undefined)?.[0]?.messageKey

/** A company with a branch fund holding 1 000, a bank, a general journal and the expense setup. */
async function ready(t: TestContext) {
  const r = await setup(t)
  for (const [id, code, accountType, reconcile] of [
    ['cash', '11119', 'asset_cash', false],
    ['bank', '11219', 'asset_cash', false],
    ['receivable', '13199', 'asset_receivable', true],
    ['employee', '13889', 'asset_current', true],
    ['custody', '33899', 'liability_current', false],
    ['transit', '11399', 'asset_current', false],
    ['flowers', '64199', 'expense', false],
    ['vat-in', '13319', 'asset_current', false],
    ['payable', '33889', 'liability_current', true],
    ['advance', '14199', 'asset_current', true],
  ] as const)
    await r.save('account.saveAccount', { id, code, name: id, accountType, reconcile })
  await r.save('account.saveJournal', {
    id: 'cash',
    name: 'Cash',
    code: 'CSH',
    type: 'cash',
    defaultAccountId: 'cash',
  })
  await r.save('account.saveJournal', {
    id: 'bank',
    name: 'Bank',
    code: 'BNK',
    type: 'bank',
    defaultAccountId: 'bank',
  })
  await r.save('account.saveJournal', { id: 'misc', name: 'Misc', code: 'MSC', type: 'general' })
  await r.save('account.saveBankAccount', {
    id: 'bank',
    name: 'Bank',
    journalId: 'bank',
    liquidityAccountId: 'bank',
    clearingAccountId: 'transit',
    suspenseAccountId: 'custody',
    currency: 'VND',
  })
  await r.save('account.saveTax', {
    id: 'vat10',
    name: 'VAT 10%',
    typeTaxUse: 'purchase',
    amountType: 'percent',
    amount: '10',
    accountId: 'vat-in',
  })
  const fund = await r.save('sale.saveBranchFund', {
    branchId: 'root:acme',
    journalId: 'cash',
    receivableAccountId: 'receivable',
    employeeAccountId: 'employee',
    advanceAccountId: 'custody',
    transitAccountId: 'transit',
    cashLimit: '0',
    differenceLimit: '0',
  })
  // Money into the fund the way a branch gets it: a customer pays cash for an order.
  await r.add({ productUomId: 'each', productUomQty: '2', priceUnit: '500' })
  await r.save('sale.confirmOrder', { id: 'order' })
  await r.save('sale.collectOrderPayment', {
    id: 'till',
    orderId: 'order',
    fundId: fund.id,
    method: 'cash',
    amount: '1000',
  })
  await r.save('partner.savePartner', { id: 'clerk-person', kind: 'person', name: 'Clerk' })
  // The job roles are installed from the deployment's templates, as a tenant's are.
  await r.app.fixture.call(
    'user.syncRoleTemplates',
    {},
    { actor: 'system:role-templates', scope: { company: 'acme', branches: null } },
  )
  const people: Record<string, Awaited<ReturnType<typeof r.app.client.anonymous>>> = {}
  for (const [id, role] of [
    ['clerk', 'sales-representative'],
    ['manager', 'sales-manager'],
    ['accountant', 'accountant'],
    ['auditor', 'tenant-auditor'],
  ] as const) {
    await r.fixture('user.createUser', {
      id,
      login: id,
      password: 'test-password',
      name: id,
      defaultCompanyId: 'acme',
      ...(id === 'clerk' ? { partnerId: 'clerk-person' } : {}),
    })
    await r.fixture('user.grantCompany', { id: `${id}-company`, userId: id, companyId: 'acme' })
    await r.fixture('user.assignRole', { id: `${id}-role`, userId: id, roleId: `commerce.${role}` })
    people[id] = r.app.client.anonymous()
    await people[id]!.login({ login: id, password: 'test-password' })
  }
  await r.save('expense.saveSettings', {
    expectedRevision: 0,
    journalId: 'misc',
    payableAccountId: 'payable',
    advanceAccountId: 'advance',
    categories: [{ id: 'cat-flowers', name: 'Hoa', accountId: 'flowers', active: true }],
  })
  const today = String((await r.call('expense.getExpense', {})).today)
  const as = async (who: string, fn: string, input: Row) => (await people[who]!.call<Row>(fn, input)).value
  const spend = (input: Row = {}) => ({
    id: 'spend',
    expectedRevision: 0,
    date: today,
    branchId: 'root:acme',
    categoryId: 'cat-flowers',
    ref: 'Hoa tươi quầy',
    amount: '300',
    source: 'fund',
    document: 'paper',
    taxId: 'vat10',
    invoiceNumber: 'HD-1',
    ...input,
  })
  const lines = (moveId: string) =>
    r.app.adapter!.all(
      `SELECT "accountId", "debit", "credit", "partnerId" FROM account_move_line WHERE "moveId" = ${process.env.KET_COMMERCE_PG ? '$1' : '?'} ORDER BY id`,
      [moveId],
    )
  const balance = async () => ((await r.call('sale.getCollectionWorkspace', {})).funds as Row[])[0]!.balance
  return { ...r, people, as, spend, lines, balance, today, fund }
}

test('expenses: four-eyes flow posts the fund spend once, with VAT, and lowers the fund balance', async (t) => {
  const r = await ready(t)
  const saved = await r.as('clerk', 'expense.saveExpense', r.spend())
  assert.equal(saved.ok, true, JSON.stringify(saved))
  assert.match(String(saved.name), /^CP\/\d{4}\/0001$/)
  // A create retried with the same values returns the first; nothing is numbered twice.
  const again = await r.as('clerk', 'expense.saveExpense', r.spend())
  assert.equal(again.duplicate, true)
  assert.equal(again.name, saved.name)
  const submitted = await r.as('clerk', 'expense.submitExpense', r.spend({ expectedRevision: 1 }))
  assert.equal(submitted.state, 'submitted')
  // Submitting saved the edits first: one revision for the save, one for the state.
  assert.equal(submitted.revision, 3)
  // The requester holds no approval, and an approver who asked for the money may not approve it.
  await assert.rejects(
    r.as('clerk', 'expense.approveExpense', { id: 'spend', expectedRevision: 3 }),
    (e: unknown) => (e as { status: number }).status === 403,
  )
  const approved = await r.as('manager', 'expense.approveExpense', { id: 'spend', expectedRevision: 3 })
  assert.equal(approved.state, 'approved')
  assert.equal(
    (await r.as('manager', 'expense.approveExpense', { id: 'spend', expectedRevision: 3 })).duplicate,
    true,
  )
  // An approver does not pay; the accountant does.
  await assert.rejects(
    r.as('manager', 'expense.postExpense', { id: 'spend', expectedRevision: 4 }),
    (e: unknown) => (e as { status: number }).status === 403,
  )
  const posted = await r.as('accountant', 'expense.postExpense', { id: 'spend', expectedRevision: 4 })
  assert.equal(posted.state, 'posted', JSON.stringify(posted))
  assert.equal(posted.moveId, 'expense:spend')
  const retried = await r.as('accountant', 'expense.postExpense', { id: 'spend', expectedRevision: 4 })
  assert.equal(retried.duplicate, true)
  const entry = await r.lines('expense:spend')
  assert.deepEqual(
    entry.map((row) => [row.accountId, String(row.debit), String(row.credit)]),
    [
      ['cash', '0', '300'],
      ['flowers', '300', '0'],
      ['cash', '0', '30'],
      ['vat-in', '30', '0'],
    ],
  )
  assert.equal(await r.balance(), '670')
  const view = await r.as('auditor', 'expense.getExpense', { id: 'spend' })
  assert.deepEqual(view.commands, [])
  assert.equal((view.entry as Row).id, 'expense:spend')
})

test('expenses: employee and advance sources credit the configured account with the employee as partner', async (t) => {
  const r = await ready(t)
  for (const [id, source, account] of [
    ['paid', 'employee', 'payable'],
    ['advanced', 'advance', 'advance'],
  ] as const) {
    const input = r.spend({
      id,
      source,
      employeePartnerId: 'clerk-person',
      document: 'none',
      noInvoice: 'nonDeductible',
      taxId: null,
    })
    await r.as('clerk', 'expense.submitExpense', input)
    await r.as('manager', 'expense.approveExpense', { id, expectedRevision: 2 })
    assert.equal((await r.as('accountant', 'expense.postExpense', { id, expectedRevision: 3 })).ok, true)
    const credit = (await r.lines(`expense:${id}`)).find((row) => Number(row.credit) > 0)!
    assert.equal(credit.accountId, account)
    assert.equal(credit.partnerId, 'clerk-person')
  }
  assert.equal(await r.balance(), '1000')
})

test('expenses: refusals are field results and leave nothing behind', async (t) => {
  const r = await ready(t)
  assert.equal(
    error(await r.as('clerk', 'expense.saveExpense', r.spend({ date: '2999-01-01' }))),
    'expense.error.future',
  )
  assert.equal(
    error(await r.as('clerk', 'expense.saveExpense', r.spend({ amount: '0' }))),
    'expense.error.amount',
  )
  assert.equal(
    error(
      await r.as(
        'clerk',
        'expense.saveExpense',
        r.spend({ document: 'none', noInvoice: 'list02', taxId: null }),
      ),
    ),
    'expense.error.list02Seller',
  )
  assert.equal(
    error(await r.as('clerk', 'expense.saveExpense', r.spend({ source: 'bank', bankAccountId: null }))),
    'expense.error.bank',
  )
  assert.equal(
    error(await r.as('clerk', 'expense.saveExpense', r.spend({ branchId: 'root:other' }))),
    'expense.error.branch',
  )
  // An approver who asked for the money cannot approve it.
  await r.as('manager', 'expense.submitExpense', r.spend({ id: 'own' }))
  assert.equal(
    error(await r.as('manager', 'expense.approveExpense', { id: 'own', expectedRevision: 2 })),
    'expense.error.selfApproval',
  )
  assert.deepEqual((await r.as('manager', 'expense.getExpense', { id: 'own' })).commands, ['cancelExpense'])
  // More than the fund holds is refused at posting, and the spend stays approved.
  await r.as('clerk', 'expense.submitExpense', r.spend({ amount: '2000' }))
  await r.as('manager', 'expense.approveExpense', { id: 'spend', expectedRevision: 2 })
  assert.equal(
    error(await r.as('accountant', 'expense.postExpense', { id: 'spend', expectedRevision: 3 })),
    'expense.error.fundBalance',
  )
  assert.equal(
    ((await r.as('accountant', 'expense.getExpense', { id: 'spend' })).expense as Row).state,
    'approved',
  )
  assert.equal((await r.lines('expense:spend')).length, 0)
  // A refusal needs its reason; the refused spend takes no further command.
  assert.equal(
    error(
      await r.as('accountant', 'expense.refuseExpense', { id: 'spend', expectedRevision: 3, reason: ' ' }),
    ),
    'expense.error.reason',
  )
  assert.equal(
    (
      await r.as('accountant', 'expense.refuseExpense', {
        id: 'spend',
        expectedRevision: 3,
        reason: 'Quá quỹ',
      })
    ).state,
    'refused',
  )
  assert.equal(
    error(await r.as('accountant', 'expense.postExpense', { id: 'spend', expectedRevision: 4 })),
    'expense.error.state',
  )
})

test('expenses: company and branch scope are enforced on the server', async (t) => {
  const r = await ready(t)
  await r.as('clerk', 'expense.saveExpense', r.spend())
  // Another company does not see it.
  assert.equal(await r.fixture('expense.getExpense', { id: 'spend' }, 'other'), null)
  const other = await r.fixture('expense.listExpenses', {}, 'other')
  assert.equal(other.total, 0)
  // A session narrowed to another branch neither sees nor changes it.
  await r.save('company.saveBranch', { id: 'north', companyId: 'acme', name: 'North', code: 'NO' })
  const narrowed = { scope: { company: 'acme', branches: ['north'] } }
  assert.equal((await r.app.fixture.call<Row>('expense.getExpense', { id: 'spend' }, narrowed)).value, null)
  assert.equal(((await r.app.fixture.call<Row>('expense.listExpenses', {}, narrowed)).value as Row).total, 0)
  const refused = (
    await r.app.fixture.call<Row>(
      'expense.cancelExpense',
      { id: 'spend', expectedRevision: 1, reason: 'x' },
      narrowed,
    )
  ).value
  assert.equal(error(refused), 'expense.error.missing')
  // Someone else's draft is the requester's to change.
  assert.equal(
    error(await r.as('manager', 'expense.saveExpense', r.spend({ expectedRevision: 1, ref: 'Đổi' }))),
    'expense.error.owner',
  )
  // The auditor reads but cannot write.
  assert.equal(((await r.as('auditor', 'expense.listExpenses', {})) as Row).total, 1)
  await assert.rejects(
    r.as('auditor', 'expense.saveExpense', r.spend({ id: 'audit' })),
    (e: unknown) => (e as { status: number }).status === 403,
  )
  // The same spend recorded again in the other branch: someone working in both is warned of the
  // twin, but a reader of the other branch only is never told the number of a spend they cannot open.
  await r.as('clerk', 'expense.saveExpense', r.spend({ expectedRevision: 1, sellerName: 'Hoa Lan' }))
  await r.fixture('user.grantBranch', { id: 'clerk-north', userId: 'clerk', branchId: 'north' })
  await r.people.clerk!.login({ login: 'clerk', password: 'test-password' })
  const twin = await r.as(
    'clerk',
    'expense.saveExpense',
    r.spend({
      id: 'north-spend',
      branchId: 'north',
      sellerName: 'Hoa Lan',
      source: 'employee',
      employeePartnerId: 'clerk-person',
    }),
  )
  assert.equal(twin!.ok, true, JSON.stringify(twin))
  const name = String(((await r.call('expense.getExpense', { id: 'spend' })).expense as Row).name)
  // The clerk now works in both branches and is told about the twin.
  const both = ((await r.as('clerk', 'expense.getExpense', { id: 'north-spend' })) as Row).warnings
  assert.deepEqual(both, [{ code: 'duplicate', params: { name } }])
  const north = (
    (await r.app.fixture.call<Row>('expense.getExpense', { id: 'north-spend' }, narrowed)).value as Row
  ).warnings as Row[]
  assert.deepEqual(north, [])
})

test('expenses: an invoice to come is recorded after posting; the purchase list reads posted list02 spends', async (t) => {
  const r = await ready(t)
  await r.as(
    'clerk',
    'expense.submitExpense',
    r.spend({ document: 'awaiting', taxId: null, invoiceNumber: null }),
  )
  await r.as('manager', 'expense.approveExpense', { id: 'spend', expectedRevision: 2 })
  await r.as('accountant', 'expense.postExpense', { id: 'spend', expectedRevision: 3 })
  assert.equal(((await r.as('accountant', 'expense.listExpenses', { filter: 'awaiting' })) as Row).total, 1)
  assert.deepEqual((await r.as('accountant', 'expense.getExpense', { id: 'spend' })).commands, [
    'resolveDocument',
  ])
  assert.equal(
    error(
      await r.as('accountant', 'expense.resolveDocument', {
        id: 'spend',
        expectedRevision: 4,
        document: 'none',
        noInvoice: 'list02',
      }),
    ),
    'expense.error.list02Seller',
  )
  const resolved = await r.as('accountant', 'expense.resolveDocument', {
    id: 'spend',
    expectedRevision: 4,
    document: 'none',
    noInvoice: 'list02',
    sellerName: 'Cô Lan',
    sellerIdNumber: '079200000001',
  })
  assert.equal(resolved.ok, true, JSON.stringify(resolved))
  const list = (await r.as('accountant', 'expense.listExpenses', { filter: 'list02' })) as Row
  assert.deepEqual(
    (list.rows as Row[]).map((row) => [row.sellerName, row.sellerIdNumber, row.total]),
    [['Cô Lan', '079200000001', '300']],
  )
  assert.equal((await r.lines('expense:spend')).length, 2)
})

test('expenses: screens serve their context by permission, and deny without it', async (t) => {
  const r = await ready(t)
  await r.as('clerk', 'expense.submitExpense', r.spend())
  const clerk = r.people.clerk!,
    auditor = r.people.auditor!
  assert.equal((await clerk.get('/admin/sales/expenses?company=acme&lang=en')).status, 200)
  const read = await clerk.post(
    '/admin/sales/expenses/read?company=acme&lang=en',
    JSON.stringify({ href: '/admin/sales/expenses?company=acme&lang=en&filter=submitted' }),
    { headers: { 'content-type': 'application/json' } },
  )
  assert.equal(read.status, 200)
  const answer = ((await read.json()) as { value: Row }).value
  assert.deepEqual(
    (answer.rows as Row[]).map((row) => [row.stateLabel, row.total, row.document]),
    [['Awaiting approval', '₫330', 'Paper invoice or receipt']],
  )
  assert.match(String((answer.rows as Row[])[0]!.detailHref), /^\/admin\/sales\/expenses\/spend\?/)
  // The requester sees their own spend with nothing to do but cancel it; the approver may decide.
  const context = async (client: typeof clerk, id: string) => {
    const response = await client.get(`/admin/sales/expenses/${id}/context?company=acme&lang=en`)
    return {
      status: response.status,
      data: response.status === 200 ? ((await response.json()) as { data: Row }).data : null,
    }
  }
  assert.deepEqual((await context(clerk, 'spend')).data!.commands, ['cancelExpense'])
  assert.deepEqual((await context(r.people.manager!, 'spend')).data!.commands, [
    'approveExpense',
    'refuseExpense',
  ])
  assert.deepEqual((await context(auditor, 'spend')).data!.commands, [])
  // Reading is not creating: the auditor cannot open a new expense, and an unknown id is not found.
  assert.equal((await context(auditor, 'new')).status, 403)
  assert.equal((await context(clerk, 'missing')).status, 404)
  const created = await context(clerk, 'new')
  assert.equal((created.data!.record as Row).date, r.today)
  assert.deepEqual(created.data!.commands, ['saveExpense', 'submitExpense'])
  // Settings: everyone who reads expenses reads them; only the configurer saves.
  const settings = await clerk.get('/admin/sales/expense-settings/context?company=acme&lang=en')
  assert.equal(settings.status, 200)
  assert.equal(((await settings.json()) as { data: Row }).data.save, false)
  // Someone without an expense grant is turned away from every screen.
  await r.fixture('user.createUser', {
    id: 'outsider',
    login: 'outsider',
    password: 'test-password',
    name: 'Outsider',
    defaultCompanyId: 'acme',
  })
  await r.fixture('user.grantCompany', { id: 'outsider-company', userId: 'outsider', companyId: 'acme' })
  const outsider = r.app.client.anonymous()
  await outsider.login({ login: 'outsider', password: 'test-password' })
  for (const path of [
    '/admin/sales/expenses?company=acme',
    '/admin/sales/expenses/spend?company=acme',
    '/admin/sales/expenses/spend/context?company=acme',
    '/admin/sales/expense-settings/context?company=acme',
  ])
    assert.equal((await outsider.get(path)).status, 403, path)
  const crossSite = await clerk.post(
    '/admin/sales/expenses/read?company=acme',
    JSON.stringify({ href: '/admin/sales/expenses?company=acme' }),
    { headers: { 'content-type': 'application/json', origin: 'https://elsewhere.example' } },
  )
  assert.equal(crossSite.status, 403)
})

test('expenses: the category picker searches categories and creates a missing one for a configurer only', async (t) => {
  const r = await ready(t)
  const context = async (who: string) => {
    const response = await r.people[who]!.get('/admin/sales/expenses/new/context?company=acme&lang=en')
    assert.equal(response.status, 200)
    return ((await response.json()) as { data: Row }).data
  }
  // The requester searches; only whoever configures expenses is offered creation and its accounts.
  const clerkView = await context('clerk')
  assert.deepEqual(clerkView.categoryAccess, { list: true, create: false })
  assert.deepEqual(clerkView.accounts, [])
  const accountantView = await context('accountant')
  assert.deepEqual(accountantView.categoryAccess, { list: true, create: true })
  assert.ok(
    (accountantView.accounts as Row[]).some(
      (row) => row.value === 'flowers' && row.label === '64199 flowers',
    ),
  )
  const revision = async () => Number(((await r.call('expense.getSettings', {})).settings as Row).revision)
  const before = await revision()
  // A typed name becomes a category with its account, and the settings revision moves on.
  assert.deepEqual(
    await r.as('accountant', 'expense.createCategory', {
      id: 'cat-water',
      name: '  Nước   uống ',
      accountId: 'flowers',
    }),
    { id: 'cat-water', name: 'Nước uống', created: true },
  )
  assert.equal(await revision(), before + 1)
  // A retry of that create, same id and name, answers with the category and writes nothing.
  assert.deepEqual(
    await r.as('accountant', 'expense.createCategory', {
      id: 'cat-water',
      name: 'nước uống',
      accountId: 'flowers',
    }),
    { id: 'cat-water', name: 'Nước uống', created: false },
  )
  assert.equal(await revision(), before + 1)
  // The picker searches by name, accent and case blind, each described by its account code.
  assert.deepEqual(await r.as('clerk', 'expense.listCategories', { search: 'NUOC', limit: 5 }), [
    { id: 'cat-water', name: 'Nước uống', account: '64199' },
  ])
  // The same name again answers with the category that has it, under any id: no twin.
  assert.deepEqual(
    await r.as('accountant', 'expense.createCategory', { id: 'twin', name: 'hoa', accountId: 'flowers' }),
    {
      id: 'cat-flowers',
      name: 'Hoa',
      created: false,
    },
  )
  assert.deepEqual(
    ((await r.call('expense.getSettings', {})).categories as Row[]).map((row) => row.id),
    ['cat-flowers', 'cat-water'],
  )
  // Refusals reach the picker as a message in the reader's language; nothing is written.
  const refused = async (input: Row, message: string) => {
    const categories = (await r.call('expense.getSettings', {})).categories
    await assert.rejects(
      () => r.people.accountant!.call('expense.createCategory', input),
      (failure: { status: number; body: { message: string } }) => {
        assert.equal(failure.status, 400)
        assert.equal(failure.body.message, message)
        return true
      },
    )
    assert.deepEqual((await r.call('expense.getSettings', {})).categories, categories)
  }
  await refused({ id: 'blank', name: '  ', accountId: 'flowers', lang: 'en' }, 'This is required.')
  await refused({ id: 'no-account', name: 'Sửa chữa', lang: 'vi' }, 'Chọn tài khoản kế toán đang dùng.')
  await refused(
    { id: 'cat-water', name: 'Nước', accountId: 'flowers', lang: 'vi' },
    'Sửa danh mục đã có tại Thiết lập khoản chi.',
  )
  // An archived name is restored in settings, not recreated from the picker.
  await r.save('expense.saveSettings', {
    expectedRevision: await revision(),
    journalId: 'misc',
    payableAccountId: 'payable',
    advanceAccountId: 'advance',
    categories: [{ id: 'cat-flowers', name: 'Hoa', accountId: 'flowers', active: true }],
  })
  await refused(
    { id: 'again', name: 'nước uống', accountId: 'flowers', lang: 'en' },
    'This category is archived. A manager turns it back on in Expense settings.',
  )
  // Without the configuration grant the server refuses the create, whatever the page showed.
  await assert.rejects(
    () =>
      r.people.clerk!.call('expense.createCategory', {
        id: 'cat-clerk',
        name: 'Vật tư',
        accountId: 'flowers',
      }),
    { status: 403 },
  )
  // The spend is saved with a category just created in its picker.
  await r.as('accountant', 'expense.createCategory', {
    id: 'cat-supplies',
    name: 'Vật tư',
    accountId: 'flowers',
  })
  assert.equal((await r.as('clerk', 'expense.saveExpense', r.spend({ categoryId: 'cat-supplies' }))).ok, true)
  assert.equal(((await r.call('expense.getExpense', { id: 'spend' })).expense as Row).category, 'Vật tư')
})
