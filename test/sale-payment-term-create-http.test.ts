import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Row } from '@ketvietlab/ketjs'
import { boot, setup } from './fixtures/sale/commerce.ts'

type Access = { list: boolean; create: boolean }
type QuotationContext = { data: { paymentTerms?: Access; choices: { terms: Row[] } } }

const NEW_QUOTATION = '/admin/sales/record/new/context?lang=vi'

test('Commerce quotation creates a missing payment term in its picker and keeps existing terms to the terms screen', async (t) => {
  const { call, save, app } = await setup(t)
  const terms = async () =>
    (await call('account.listPaymentTerms', { includeArchived: true })) as unknown as Row[]
  // The new quotation offers the picker's reads and its create command to whoever may.
  const page = (await (await app.client.get(NEW_QUOTATION)).json()) as QuotationContext
  assert.deepEqual(page.data.paymentTerms, { list: true, create: true })

  // A typed name and days become a term that asks for the whole amount that many days on.
  assert.deepEqual(
    await call('account.createPaymentTerm', {
      id: 'net-45',
      name: '  Trả   sau 45 ngày ',
      nbDays: '45',
      lang: 'vi',
    }),
    { id: 'net-45', name: 'Trả sau 45 ngày' },
  )
  const created = (await terms()).find((row) => row.id === 'net-45')!
  assert.equal(created.active, true)
  assert.deepEqual(
    (created.lines as Row[]).map(({ value, valueAmount, delayType, nbDays }) => ({
      value,
      valueAmount: Number(valueAmount),
      delayType,
      nbDays: Number(nbDays),
    })),
    [{ value: 'percent', valueAmount: 100, delayType: 'days_after', nbDays: 45 }],
  )
  // The picker searches as people type, without accents, and asks for a few at a time.
  assert.deepEqual(
    ((await call('account.listPaymentTerms', { search: 'tra sau 45', limit: 5 })) as unknown as Row[]).map(
      (row) => row.id,
    ),
    ['net-45'],
  )
  // The context the page reads again once the term exists lists it, and the quotation keeps it.
  const again = (await (await app.client.get(NEW_QUOTATION)).json()) as QuotationContext
  assert.ok(again.data.choices.terms.some((row) => row.id === 'net-45'))
  await save('sale.createOrder', {
    id: 'quote-45',
    partnerId: 'buyer',
    warehouseId: 'wh',
    paymentTermId: 'net-45',
  })
  assert.equal((await call('sale.getOrder', { id: 'quote-45' })).paymentTermId, 'net-45')

  // A refusal reaches the picker as a message in the reader's language, and nothing is written.
  const refused = async (input: Row, message: string) => {
    const before = await terms()
    await assert.rejects(
      () => call('account.createPaymentTerm', input),
      (error: { status: number; body: { message: string } }) => {
        assert.equal(error.status, 400)
        assert.equal(error.body.message, message)
        return true
      },
    )
    assert.deepEqual(await terms(), before)
  }
  await refused(
    { id: 'dup', name: 'TRẢ SAU 45 NGÀY', nbDays: '30', lang: 'vi' },
    'Đã có điều khoản “Trả sau 45 ngày”. Chọn điều khoản đó trong danh sách.',
  )
  await save('account.savePaymentTerm', { id: 'old', name: 'Net 60', active: false })
  await refused(
    { id: 'dup', name: 'net 60', nbDays: '60', lang: 'en' },
    'The payment term “Net 60” is archived. Restore it on the Payment terms screen or use another name.',
  )
  // Two pickers creating the same new name at once make one term; the other is told it exists.
  const race = await Promise.allSettled(
    ['race-a', 'race-b'].map((id) =>
      call('account.createPaymentTerm', { id, name: 'Trả sau 50 ngày', nbDays: '50', lang: 'vi' }),
    ),
  )
  assert.deepEqual(race.map((outcome) => outcome.status).sort(), ['fulfilled', 'rejected'])
  assert.equal(
    (
      (race.find((outcome) => outcome.status === 'rejected') as PromiseRejectedResult).reason as {
        body: { message: string }
      }
    ).body.message,
    'Đã có điều khoản “Trả sau 50 ngày”. Chọn điều khoản đó trong danh sách.',
  )
  assert.equal((await terms()).filter((row) => row.name === 'Trả sau 50 ngày').length, 1)
  await refused({ id: 'blank', name: '   ', nbDays: '10', lang: 'en' }, 'Enter a name for the payment term.')
  for (const nbDays of ['', 'abc', '-1', '1.5', '366'])
    await refused(
      { id: 'days', name: 'Bad days', nbDays, lang: 'vi' },
      'Số ngày phải là số nguyên từ 0 đến 365.',
    )
  assert.equal(
    (await call('account.createPaymentTerm', { id: 'now', name: 'Trả ngay khi nhận', nbDays: '0' })).id,
    'now',
  )
  assert.equal(
    (await call('account.createPaymentTerm', { id: 'year', name: 'Trả trong năm', nbDays: '365' })).id,
    'year',
  )
  // The picker's Edit command posts an existing id: a term that exists changes on its screen only.
  await refused(
    { id: 'net-45', name: 'Net 45', nbDays: '45', lang: 'vi' },
    'Sửa điều khoản đã có ở màn Điều khoản thanh toán.',
  )
  assert.equal((await terms()).find((row) => row.id === 'net-45')!.name, 'Trả sau 45 ngày')
})

test('Commerce lets sellers choose a payment term and only those granted it create one (owner D-21)', async (t) => {
  const { app, fixture } = await boot(t)
  assert.equal(
    (await app.fixture.call<Row>('user.syncRoleTemplates', {}, { actor: 'system:role-templates' })).value.ok,
    true,
  )
  // A seller chooses from the company's terms; the sales manager and the company administrator
  // also create one from the picker, as does the accountant who keeps the terms. Neither the
  // administrator, the accountant nor the auditor writes quotations, so each also sells here.
  for (const [id, roleIds, access] of [
    ['seller', ['commerce.sales-representative'], { list: true, create: false }],
    ['manager', ['commerce.sales-manager'], { list: true, create: true }],
    [
      'admin',
      ['commerce.sales-representative', 'commerce.company-administrator'],
      { list: true, create: true },
    ],
    ['accountant', ['commerce.sales-representative', 'commerce.accountant'], { list: true, create: true }],
    ['auditor', ['commerce.sales-representative', 'commerce.tenant-auditor'], { list: true, create: false }],
  ] as const) {
    const roleId = roleIds.join(' + ')
    await fixture('user.createUser', {
      id,
      login: id,
      password: 'test-password',
      name: id,
      defaultCompanyId: 'acme',
    })
    await fixture('user.grantCompany', { id: `${id}-company`, userId: id, companyId: 'acme' })
    for (const [index, role] of roleIds.entries())
      await fixture('user.assignRole', { id: `${id}-role-${index}`, userId: id, roleId: role })
    const client = app.client.anonymous()
    await client.login({ login: id, password: 'test-password' })
    const response = await client.get(NEW_QUOTATION)
    assert.equal(response.status, 200, `${roleId} opens a new quotation`)
    const page = (await response.json()) as QuotationContext
    assert.deepEqual(page.data.paymentTerms, access, `${roleId} sees the picker it may use`)
    // Whoever chooses a term reads the company's terms, searched as the picker searches them.
    assert.ok(
      Array.isArray((await client.call<Row[]>('account.listPaymentTerms', { search: '', limit: 5 })).value),
    )
    const input = { id: `${id}-term`, name: `By ${id}`, nbDays: '15' }
    if (access.create)
      assert.equal((await client.call<Row>('account.createPaymentTerm', input)).value.id, `${id}-term`)
    else await assert.rejects(() => client.call('account.createPaymentTerm', input), { status: 403 })
  }
})
