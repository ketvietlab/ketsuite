import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { setup } from './fixtures/sale/commerce.ts'
import { quoteNet, quoteTax } from '../packages/ketsuite/src/modules/crm_backend/sales/dialogs.mjs'
import {
  companyTaxPriceMode,
  taxesWithPriceMode,
} from '../packages/ketsuite/src/modules/account/tax-price-policy.ts'

const taxes = [
  { id: 'a', priceInclude: true },
  { id: 'b', priceInclude: false },
]
test('company price migration never guesses a mixed legacy configuration', async () => {
  const ctx = {
    scope: { company: 'acme' },
    db: { select: async (model: string) => (model === 'account.Defaults' ? [] : taxes) },
  } as unknown as Ctx
  assert.equal(await companyTaxPriceMode(ctx), null)
  assert.deepEqual(
    taxesWithPriceMode(taxes, 'included').map((t) => t.priceInclude),
    [true, true],
  )
  assert.deepEqual(
    taxesWithPriceMode(taxes, 'excluded').map((t) => t.priceInclude),
    [false, false],
  )
  assert.deepEqual(
    taxesWithPriceMode(taxes, null).map((t) => t.priceInclude),
    [true, false],
  )
  for (const included of [false, true]) {
    const uniform = {
      scope: { company: 'acme' },
      db: {
        select: async (model: string) => (model === 'account.Defaults' ? [] : [{ priceInclude: included }]),
      },
    } as unknown as Ctx
    assert.equal(await companyTaxPriceMode(uniform), included ? 'included' : 'excluded')
  }
})

test('commerce company pricing freezes saved quotations, supports new prices, and isolates companies', async (t) => {
  const r = await setup(t)
  await r.save('account.saveTax', {
    id: 'vat',
    name: 'VAT',
    typeTaxUse: 'sale',
    amountType: 'percent',
    amount: '10',
  })
  const add = (orderId: string, id: string) =>
    r.save('sale.addLine', {
      orderId,
      id,
      name: 'Service',
      productUomQty: '1',
      priceUnit: '110000',
      taxIds: ['vat'],
    })
  await add('order', 'old-a')
  assert.equal((await r.call('sale.getOrder', { id: 'order' })).amountTotal, '121000')
  await r.save('account.saveDefaults', { taxPriceMode: 'included' })
  await add('order', 'old-b')
  const held = await r.call('sale.getOrder', { id: 'order' })
  assert.equal(held.taxPriceMode, 'excluded')
  assert.equal(held.amountTotal, '242000')
  await assert.rejects(
    r.call('sale.createOrder', {
      id: 'spoof',
      partnerId: 'buyer',
      warehouseId: 'wh',
      taxPriceMode: 'excluded',
    }),
    /unknown input/,
  )
  await r.save('sale.createOrder', { id: 'new', partnerId: 'buyer', warehouseId: 'wh' })
  await add('new', 'new-a')
  const fresh = await r.call('sale.getOrder', { id: 'new' })
  assert.equal(fresh.taxPriceMode, 'included')
  assert.deepEqual([fresh.amountUntaxed, fresh.amountTax, fresh.amountTotal], ['100000', '10000', '110000'])
  assert.equal((await r.fixture('account.getDefaults', {}, 'other')).taxPriceMode, 'excluded')
  assert.equal((await r.call('account.saveDefaults', { taxPriceMode: 'per_tax' })).ok, false)
  // Tax inputs do not create an exception to the company's policy.
  await assert.rejects(
    r.call('account.saveTax', {
      id: 'vat',
      name: 'VAT',
      typeTaxUse: 'sale',
      amountType: 'percent',
      amount: '10',
      priceInclude: false,
    }),
    /unknown input/,
  )
  const quote = await r.call('account.quoteLine', { taxIds: ['vat'], quantity: '1', priceUnit: '110000' })
  assert.equal(quote.amountTotal, '110000')
  assert.equal(quote.amountUntaxed, '100000')
  await r.save('account.saveDefaults', { taxPriceMode: 'excluded' })
  await add('new', 'new-b')
  assert.equal((await r.call('sale.getOrder', { id: 'new' })).amountTotal, '220000')
})

test('commerce invoices and purchase drafts retain their creation policy across company changes', async (t) => {
  const r = await setup(t, { taxPriceMode: 'included' })
  for (const [id, code, accountType] of [
    ['income', '400', 'income'],
    ['receivable', '110', 'asset_receivable'],
    ['tax-account', '210', 'liability_current'],
  ])
    await r.save('account.saveAccount', { id, code, name: id, accountType })
  await r.save('account.saveJournal', { id: 'journal', name: 'Sales', code: 'SAL', type: 'sale' })
  await r.save('account.saveTax', {
    id: 'vat',
    name: 'VAT',
    typeTaxUse: 'sale',
    amountType: 'percent',
    amount: '10',
    accountId: 'tax-account',
  })
  const invoice = (id: string) =>
    r.save('account.createInvoice', {
      id,
      journalId: 'journal',
      moveType: 'out_invoice',
      partnerId: 'buyer',
      description: 'Service',
      quantity: '1',
      priceUnit: '110000',
      lineAccountId: 'income',
      counterpartAccountId: 'receivable',
      taxIds: ['vat'],
    })
  await invoice('invoice-old')
  const before = await r.call('account.getMove', { id: 'invoice-old' })
  assert.equal(before.taxPriceMode, 'included')
  assert.equal(before.amountTotal, '110000')
  await r.save('partner.grantRole', { id: 'supplier-role', partnerId: 'buyer', role: 'supplier' })
  const types = (await r.call('stock.listPickingTypes', {})) as unknown as Row[]
  const incoming = types.find((type) => type.code === 'incoming')!
  await r.save('purchase.createOrder', { id: 'purchase-old', partnerId: 'buyer', pickingTypeId: incoming.id })
  await r.save('account.saveTax', {
    id: 'purchase-vat',
    name: 'Input VAT',
    typeTaxUse: 'purchase',
    amountType: 'percent',
    amount: '10',
  })
  await r.save('account.saveDefaults', { taxPriceMode: 'excluded' })
  await r.save('purchase.addLine', {
    id: 'purchase-line',
    orderId: 'purchase-old',
    productId: r.productId,
    productUomId: 'each',
    productQty: '1',
    priceUnit: '110000',
    taxId: 'purchase-vat',
  })
  const purchase = await r.call('purchase.getOrder', { id: 'purchase-old' })
  assert.equal(purchase.taxPriceMode, 'included')
  assert.equal(purchase.amountTotal, '110000')
  assert.deepEqual(await r.call('account.getMove', { id: 'invoice-old' }), before)
  await invoice('invoice-new')
  assert.equal((await r.call('account.getMove', { id: 'invoice-new' })).amountTotal, '121000')
})

test('commerce legacy migration is explicit and does not rewrite saved draft tax interpretation', async (t) => {
  const r = await setup(t)
  for (const id of ['old-included', 'old-excluded'])
    await r.save('account.saveTax', { id, name: id, typeTaxUse: 'sale', amountType: 'percent', amount: '10' })
  // A database created before company policy: no document snapshot and differing tax flags.
  await r.app.adapter!.run(`UPDATE account_tax SET "priceInclude" = TRUE WHERE id = 'old-included'`)
  await r.app.adapter!.run(`UPDATE sale_order SET "taxPriceMode" = NULL WHERE id = 'order'`)
  assert.equal((await r.call('account.getDefaults', {})).taxPriceMode, null)
  const blocked = await r.call('sale.createOrder', { id: 'blocked', partnerId: 'buyer', warehouseId: 'wh' })
  assert.equal(blocked.ok, false)
  await r.save('account.saveDefaults', { taxPriceMode: 'excluded' })
  await r.save('sale.addLine', {
    id: 'legacy-line',
    orderId: 'order',
    name: 'Legacy service',
    productUomQty: '1',
    priceUnit: '110000',
    taxIds: ['old-included'],
  })
  const legacy = await r.call('sale.getOrder', { id: 'order' })
  assert.equal(legacy.amountUntaxed, '100000')
  assert.equal(legacy.amountTotal, '110000')
  const current = await r.call('account.quoteLine', {
    taxIds: ['old-included'],
    quantity: '1',
    priceUnit: '110000',
  })
  assert.equal(current.amountTotal, '121000')
  const raw = await r.app.adapter!.all(`SELECT "priceInclude" FROM account_tax WHERE id = 'old-included'`)
  assert.equal(Boolean(raw[0]!.priceInclude), true)
})

test('commerce settings expose one company selector and tax forms expose no override', async (t) => {
  const r = await setup(t)
  for (const lang of ['vi', 'en']) {
    const response = await r.app.client.get('/admin/accounting/defaults?lang=' + lang)
    assert.equal(response.status, 200)
    const html = await response.text()
    assert.match(html, /name="taxPriceMode"/)
    assert.match(html, /value="included"/)
    assert.match(html, /value="excluded"/)
    const taxPage = await r.app.client.get('/admin/accounting/taxes?create=1&lang=' + lang)
    assert.equal(taxPage.status, 200)
    assert.doesNotMatch(await taxPage.text(), /name="priceInclude"|data-col="included"/)
  }
})

test('commerce accounting settings keep the company policy read-only without save permission', async (t) => {
  const r = await setup(t)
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
  for (const fnKey of [
    'account.getDefaults',
    'account.listAccounts',
    'account.listCategoryAccounts',
    'product.listCategories',
    'account.listJournals',
    'account.listTaxes',
    'account.listPaymentTerms',
    'partner.listPartners',
    'company.listCompanies',
    'product.listTemplates',
    'uom.listUnits',
  ])
    await r.fixture('user.grantFunction', { id: fnKey, roleId: 'reader', fnKey })
  const reader = r.app.client.anonymous()
  await reader.login({ login: 'reader', password: 'test-password' })
  const page = await reader.get('/admin/accounting/defaults?lang=vi')
  assert.equal(page.status, 200)
  const html = await page.text()
  assert.match(html, /<select[^>]*name="taxPriceMode"[^>]*disabled/)
  assert.doesNotMatch(html, /<button[^>]*form="account-defaults-form"/)
  const refused = await reader.post(
    '/admin/accounting/defaults?lang=vi',
    new URLSearchParams({ taxPriceMode: 'included' }),
    { headers: { 'content-type': 'application/x-www-form-urlencoded' }, redirect: 'manual' },
  )
  assert.equal(refused.status, 403)
  assert.equal((await r.call('account.getDefaults', {})).taxPriceMode, 'excluded')
})

test('commerce CRM quotes accept included company prices and keep frozen totals in their read model', async (t) => {
  const r = await setup(t, { taxPriceMode: 'included', crmSalesUI: true })
  await r.save('account.saveTax', {
    id: 'vat',
    name: 'VAT',
    typeTaxUse: 'sale',
    amountType: 'percent',
    amount: '10',
  })
  await r.save('crm.bootstrap.defaults', { idempotencyKey: 'crm-defaults' })
  await r.save('crm.case.save', {
    id: 'deal',
    kind: 'opportunity',
    name: 'Pricing test',
    partnerId: 'buyer',
    stageId: 'crm-stage-proposition',
    idempotencyKey: 'company-tax-policy-deal',
  })
  const send = async (fields: Record<string, string>) => {
    const response = await r.app.client.post(
      '/admin/crm/sales/command',
      new URLSearchParams({
        id: 'deal',
        requestId: fields.command + fields['quantity-0'],
        expires: '2099-12-31',
        'product-0': r.productId,
        'quantity-0': '1',
        'price-0': '110000',
        'discount-0': '0',
        'tax-0': '10',
        ...fields,
      }),
      {
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-crm-sales-resolve': '1' },
        redirect: 'manual',
      },
    )
    assert.equal(response.status, 200)
    const reply = (await response.json()) as { response?: unknown }
    assert.equal(reply.response, undefined, JSON.stringify(reply))
  }
  await send({ command: 'quote-create' })
  const read = async () => {
    const response = await r.app.client.post(
      '/admin/crm/sales/read',
      JSON.stringify({ query: 'screen=lead-detail&id=deal' }),
      { headers: { 'content-type': 'application/json' } },
    )
    assert.equal(response.status, 200)
    return (await response.json()) as {
      value: { taxPriceMode: string; detail: { quotes: Array<Row & { lines: Row[] }> } }
    }
  }
  const before = (await read()).value.detail.quotes[0]!
  assert.equal(before.total, 110000)
  assert.equal(before.subtotal, 100000)
  assert.equal(before.taxAmount, 10000)
  await r.save('account.saveDefaults', { taxPriceMode: 'excluded' })
  await send({
    command: 'quote-edit',
    quoteId: String(before.id),
    quoteVersion: String(before.revision),
    'quantity-0': '2',
  })
  const after = (await read()).value
  assert.equal(after.taxPriceMode, 'excluded')
  assert.equal(after.detail.quotes[0]!.taxPriceMode, 'included')
  assert.equal(after.detail.quotes[0]!.total, 220000)
  const line = { quantity: 1, price: 110000, discount: 0, tax: 10 }
  assert.equal(quoteNet(line, 'included'), 100000)
  assert.equal(quoteTax(line, 'included'), 10000)
  assert.equal(quoteNet(line, 'excluded') + quoteTax(line, 'excluded'), 121000)
})

test('commerce POS drafts preserve pricing after the company changes', async (t) => {
  const r = await setup(t, { taxPriceMode: 'included' })
  for (const [id, code, accountType] of [
    ['income', '400', 'income'],
    ['receivable', '110', 'asset_receivable'],
  ])
    await r.save('account.saveAccount', { id, code, name: id, accountType })
  await r.save('account.saveJournal', { id: 'sales', name: 'Sales', code: 'SAL', type: 'sale' })
  await r.save('account.saveTax', {
    id: 'vat',
    name: 'VAT',
    typeTaxUse: 'sale',
    amountType: 'percent',
    amount: '10',
  })
  await r.save('account.setProductTax', { templateId: 'goods', taxId: 'vat' })
  await r.save('pos.saveConfig', {
    id: 'shop',
    name: 'Shop',
    warehouseId: 'wh',
    salesJournalId: 'sales',
    revenueAccountId: 'income',
    receivableAccountId: 'receivable',
  })
  await r.save('pos.createSession', { id: 'session', configId: 'shop', userId: 'owner' })
  await r.save('pos.openSession', { id: 'session' })
  await r.save('pos.createOrder', { id: 'old-pos', sessionId: 'session' })
  await r.save('account.saveDefaults', { taxPriceMode: 'excluded' })
  await r.save('pos.createOrder', { id: 'new-pos', sessionId: 'session' })
  for (const orderId of ['old-pos', 'new-pos'])
    await r.save('pos.addLine', {
      id: orderId + '-line',
      orderId,
      productId: r.productId,
      productUomId: 'each',
      qty: '1',
      priceUnit: '110000',
    })
  const old = await r.call('pos.getOrder', { id: 'old-pos' })
  const fresh = await r.call('pos.getOrder', { id: 'new-pos' })
  assert.equal(old.taxPriceMode, 'included')
  assert.equal(old.amountTotal, '110000')
  assert.equal(fresh.taxPriceMode, 'excluded')
  assert.equal(fresh.amountTotal, '121000')
})

test('commerce policy uses the active company when both companies are readable', async (t) => {
  const r = await setup(t)
  const both = async (fn: string, input: Row, company = 'acme') =>
    (
      await r.app.fixture.call<Row>(fn, input, {
        scope: { company, companies: ['acme', 'other'], branches: null },
      })
    ).value
  // Insert the foreign defaults first so an unqualified first-row lookup is wrong.
  await r.fixture('account.saveDefaults', { taxPriceMode: 'included' }, 'other')
  await r.save('account.saveDefaults', { taxPriceMode: 'excluded' })
  assert.equal((await both('account.getDefaults', {})).id, 'account-defaults:acme')
  assert.equal((await both('account.getDefaults', {})).taxPriceMode, 'excluded')
  assert.equal((await both('account.getDefaults', {}, 'other')).taxPriceMode, 'included')
  await r.save('account.saveTax', {
    id: 'multi-vat',
    name: 'VAT',
    typeTaxUse: 'sale',
    amountType: 'percent',
    amount: '10',
  })
  const created = await both('sale.createOrder', {
    id: 'multi-order',
    partnerId: 'buyer',
    warehouseId: 'wh',
  })
  assert.notEqual(created.ok, false)
  await both('sale.addLine', {
    id: 'multi-line',
    orderId: 'multi-order',
    name: 'Service',
    productUomQty: '1',
    priceUnit: '100',
    taxIds: ['multi-vat'],
  })
  const order = await r.call('sale.getOrder', { id: 'multi-order' })
  assert.equal(order.taxPriceMode, 'excluded')
  assert.equal(order.amountTotal, '110')
  await both('account.saveDefaults', { taxPriceMode: 'included' })
  assert.equal((await r.fixture('account.getDefaults', {}, 'other')).taxPriceMode, 'included')
})

test('commerce legacy migration only compares taxes in the active company', async (t) => {
  const r = await setup(t)
  const both = async (company: string) =>
    (
      await r.app.fixture.call<Row>(
        'account.getDefaults',
        {},
        {
          scope: { company, companies: ['acme', 'other'], branches: null },
        },
      )
    ).value
  for (const company of ['acme', 'other'])
    await r.fixture(
      'account.saveTax',
      {
        id: `${company}-vat`,
        name: 'VAT',
        typeTaxUse: 'sale',
        amountType: 'percent',
        amount: '10',
      },
      company,
    )
  await r.app.adapter!.run(`UPDATE account_tax SET "priceInclude" = TRUE WHERE id = 'other-vat'`)
  assert.equal((await both('acme')).taxPriceMode, 'excluded')
  assert.equal((await both('other')).taxPriceMode, 'included')
  await r.save('account.saveTax', {
    id: 'acme-archived-input',
    name: 'Old input tax',
    typeTaxUse: 'purchase',
    amountType: 'percent',
    amount: '10',
  })
  await r.app.adapter!.run(
    `UPDATE account_tax SET "priceInclude" = TRUE, active = FALSE WHERE id = 'acme-archived-input'`,
  )
  assert.equal((await both('acme')).taxPriceMode, null)
  assert.equal((await both('other')).taxPriceMode, 'included')
})

test('commerce loyalty fallback retains saved and legacy order pricing after a company change', async (t) => {
  const r = await setup(t)
  await r.save('account.saveTax', {
    id: 'loyalty-vat',
    name: 'VAT',
    typeTaxUse: 'sale',
    amountType: 'percent',
    amount: '10',
  })
  await r.save('loyalty.program.save', {
    id: 'points',
    name: 'Points',
    programType: 'loyalty',
    currency: 'VND',
    appliesOn: 'future',
    trigger: 'auto',
    availableSale: true,
  })
  await r.save('loyalty.rule.save', {
    id: 'points-rule',
    programId: 'points',
    pointAmount: '1',
    pointMode: 'money',
    minimumQuantity: '1',
    minimumAmount: '105',
    taxMode: 'incl',
    mode: 'auto',
  })
  await r.save('sale.addLine', {
    id: 'points-line',
    orderId: 'order',
    productId: r.productId,
    productUomQty: '1',
    productUomId: 'each',
    priceUnit: '100',
    taxIds: ['loyalty-vat'],
  })
  await r.app.adapter!.run(`UPDATE sale_order_line SET "priceSubtotalIncl" = NULL WHERE id = 'points-line'`)
  await r.save('account.saveDefaults', { taxPriceMode: 'included' })
  const points = async () => {
    const evaluated = await r.call('loyalty_sale.evaluateOrder', { orderId: 'order' })
    return ((evaluated.programs as Row[])[0]?.points as number) ?? 0
  }
  assert.equal(await points(), 110)
  await r.app.adapter!.run(`UPDATE sale_order SET "taxPriceMode" = NULL WHERE id = 'order'`)
  assert.equal(await points(), 110)
})
