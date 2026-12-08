// The tax for organisations (account/buyer-tax.ts) set for a whole catalogue: the import sheet's column
// and the bulk edit field share the product page's rules, keep old → new values on their receipts, and
// what they set is what the product's Accounting card shows and what an organisation's order charges.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { Row } from '@ketvietlab/ketjs'
import { setup } from './fixtures/sale/commerce.ts'

async function seed(t: TestContext) {
  const r = await setup(t)
  for (const [id, name, typeTaxUse, amount] of [
    ['vat5', 'VAT 5%', 'sale', '5'],
    ['undeclared', 'Not declared', 'sale', '0'],
    ['input', 'Input VAT', 'purchase', '5'],
  ])
    await r.save('account.saveTax', { id, name, typeTaxUse, amountType: 'percent', amount })
  // TT99 C22: an organisation buyer is a company with a business tax code.
  await r.save('partner.savePartner', { id: 'coop', kind: 'company', name: 'Cooperative', vat: '0312345678' })
  await r.save('partner.grantRole', { id: 'coop-role', partnerId: 'coop', role: 'customer' })
  const held = await r.call('sale.getCustomer', { id: 'coop' })
  await r.save('sale.saveCustomerCredit', {
    partnerId: 'coop',
    expectedRevision: held.revision,
    creditLimit: String(held.creditLimit ?? ''),
    buyerTaxKind: 'organisation',
  })
  const taxOf = async (templateId: string) => {
    const row = await r.call('account.getProductTax', { templateId })
    return [row?.taxId ?? null, row?.organisationTaxId ?? null]
  }
  // What the product page's Accounting card reads.
  const card = async (templateId: string) => {
    const page = (await (
      await r.app.client.get(`/admin/product/templates/${templateId}/context?lang=en`)
    ).json()) as { data: Row }
    const tax = page.data.tax as Row
    return [tax.taxId, tax.organisationTaxId]
  }
  // The tax a line asking for the product's own tax takes on an order for each customer.
  const charged = async (orderId: string, partnerId: string, productId: string) => {
    await r.save('sale.createOrder', { id: orderId, partnerId, warehouseId: 'wh' })
    const order = await r.call('sale.getOrder', { id: orderId })
    const result = await r.call('sale.applyLineGrid', {
      id: orderId,
      expectedRevision: order.revision,
      changes: {
        added: [
          {
            id: 'n0',
            index: 0,
            values: {
              productId,
              productUomId: 'each',
              productUomQty: '1',
              priceUnit: '100',
              taxId: 'default',
            },
          },
        ],
        updated: [],
        removed: [],
        order: null,
      },
    })
    assert.equal(result.ok, true, JSON.stringify(result))
    return ((await r.call('sale.getOrder', { id: orderId })).lines as Row[])[0]!.taxIds
  }
  const variantOf = async (templateId: string) =>
    String(((await r.call('product.listVariants', { templateId })) as unknown as Row[])[0]!.id)
  const revision = async (id: string) =>
    String((await r.call('product.getTemplate', { id })).revisionId ?? 'initial')
  return { ...r, taxOf, card, charged, variantOf, revision }
}
const sheet = (rows: string[]) =>
  ['Product code\tProduct name\tUnit\tVAT\tTax for organisations', ...rows].join('\n')

test('an import sets the tax for organisations on new and held products and its receipt keeps old → new', async (t) => {
  const r = await seed(t)
  const created = await r.save('product.importProducts', {
    id: 'import-new',
    data: sheet(['FRUIT\tFruit\tEach\tVAT 5%\tNot declared']),
  })
  assert.equal(created.createdCount, 1)
  const receipt = await r.call('product.getImport', { id: 'import-new' })
  const fruit = String((receipt.items as Row[])[0]!.templateId)
  assert.deepEqual(await r.taxOf(fruit), ['vat5', 'undeclared'])
  assert.deepEqual((receipt.items as Row[])[0]!.changes, [
    { field: 'organisationTaxId', before: null, after: { id: 'undeclared', name: 'Not declared' } },
  ])
  // A held product: the column sets it, by rate too, and the sales tax is left as held.
  await r.save('account.setProductTax', { templateId: 'goods', taxId: 'vat5' })
  const before = await r.revision('goods')
  const updated = await r.save('product.importProducts', {
    id: 'import-held',
    data: ['Product code\tTax for organisations', 'GOODS\t0%'].join('\n'),
  })
  assert.equal(updated.changedCount, 1)
  assert.deepEqual(await r.taxOf('goods'), ['vat5', 'undeclared'])
  assert.notEqual(await r.revision('goods'), before)
  // The product page's Accounting card shows it, and an organisation's order charges it.
  assert.deepEqual(await r.card('goods'), ['vat5', 'undeclared'])
  assert.deepEqual(await r.charged('coop-order', 'coop', r.productId), ['undeclared'])
  assert.deepEqual(await r.charged('person-order', 'buyer', r.productId), ['vat5'])
  // The same value again changes nothing and names no change; a blank cell keeps what is held.
  const same = await r.save('product.importProducts', {
    id: 'import-same',
    data: ['Product code\tTax for organisations', 'GOODS\tNot declared', 'FRUIT\t'].join('\n'),
  })
  assert.equal(same.changedCount, 0)
  const sameReceipt = await r.call('product.getImport', { id: 'import-same' })
  assert.ok((sameReceipt.items as Row[]).every((item) => !(item.changes as Row[]).length))
  assert.deepEqual(await r.taxOf(fruit), ['vat5', 'undeclared'])
  // The download carries the column, and reimporting it unchanged changes nothing.
  const exported = await r.call('product.exportImportSheet', { locale: 'en' })
  assert.equal(exported.ok, true, JSON.stringify(exported))
  const [header, ...lines] = String(exported.csv).replace(/^﻿/u, '').split('\r\n')
  assert.ok(header!.includes('"Tax for organisations"'))
  assert.ok(lines.some((line) => line.startsWith('"FRUIT"') && line.includes('"Not declared"')))
  const round = await r.save('product.importProducts', { id: 'import-round', data: String(exported.csv) })
  assert.equal(round.changedCount, 0)
  assert.equal(round.createdCount, 0)
})

test('an import refuses a tax for organisations the product page would refuse, by row, and writes nothing', async (t) => {
  const r = await seed(t)
  const refused = async (id: string, rows: string[], locale = 'en') => {
    const result = await r.call('product.importProducts', { id, data: sheet(rows), locale })
    assert.equal(result.ok, false, JSON.stringify(result))
    return (result.errors as Row[])[0]!
  }
  // The second row is wrong: the first, valid, product is not created either.
  const same = await refused('same', [
    'NEWONE\tNew one\tEach\tVAT 5%\tNot declared',
    'NEWTWO\tNew two\tEach\tVAT 5%\tVAT 5%',
  ])
  assert.equal(same.code, 'product.error.import.organisationTaxSame')
  assert.deepEqual(same.params, { row: 3, column: 'Tax for organisations' })
  assert.equal((await r.call('product.listImports', {})).total, 0)
  // Compared by count: drivers return their own row arrays, which deepEqual tells apart from [].
  assert.equal(
    (await r.app.adapter!.all(`SELECT id FROM product_template WHERE name = 'New one'`, [])).length,
    0,
  )
  const needs = await refused('needs', ['NEWONE\tNew one\tEach\t\tNot declared'], 'vi')
  assert.equal(needs.code, 'product.error.import.organisationTaxNeedsTax')
  assert.deepEqual(needs.params, { row: 2, column: 'Thuế khi bán cho tổ chức' })
  // A purchase tax is no sales tax to choose.
  assert.equal(
    (await refused('purchase', ['NEWONE\tNew one\tEach\tVAT 5%\tInput VAT'])).code,
    'product.error.import.choice',
  )
  // A held mapping is left exactly as it was.
  await r.save('account.setProductTax', {
    templateId: 'goods',
    taxId: 'vat5',
    organisationTaxId: 'undeclared',
  })
  const held = await r.revision('goods')
  assert.equal(
    (
      await r.call('product.importProducts', {
        id: 'held',
        data: ['Product code\tTax for organisations', 'GOODS\tVAT 5%'].join('\n'),
      })
    ).ok,
    false,
  )
  assert.deepEqual(await r.taxOf('goods'), ['vat5', 'undeclared'])
  assert.equal(await r.revision('goods'), held)
})

test('bulk edit sets and clears the tax for organisations across products, with old → new history', async (t) => {
  const r = await seed(t)
  for (const id of ['apple', 'pear'])
    await r.save('product.saveRecord', {
      id,
      name: id,
      type: 'goods',
      uomId: 'each',
      defaultCode: id.toUpperCase(),
      listPrice: '100',
      saleOk: true,
      taxId: 'vat5',
    })
  const selected = async (ids: string[]) =>
    Promise.all(ids.map(async (id) => ({ id, revision: await r.revision(id) })))
  // The modal offers the field with its sales taxes and the clearing choice.
  const context = await r.call('product_backend.bulkContext', { products: ['apple', 'pear'], locale: 'en' })
  const data = context.data as Row
  assert.ok((data.fields as Row[]).some((row) => row.value === 'organisationTaxId'))
  assert.deepEqual(
    ((data.choices as Row).organisationTaxId as Row[]).map((row) => row.value),
    ['vat5', 'undeclared', '__clear__'],
  )
  const set = await r.save('product.bulkEditProducts', {
    id: 'set',
    products: await selected(['apple', 'pear']),
    field: 'organisationTaxId',
    value: 'undeclared',
  })
  assert.equal(set.changedCount, 2)
  for (const id of ['apple', 'pear']) assert.deepEqual(await r.card(id), ['vat5', 'undeclared'])
  assert.deepEqual(await r.charged('coop-apple', 'coop', await r.variantOf('apple')), ['undeclared'])
  assert.deepEqual(await r.charged('person-apple', 'buyer', await r.variantOf('apple')), ['vat5'])
  const cleared = await r.save('product.bulkEditProducts', {
    id: 'clear',
    products: await selected(['apple', 'pear']),
    field: 'organisationTaxId',
    value: '__clear__',
    locale: 'en',
  })
  assert.equal(cleared.changedCount, 2)
  for (const id of ['apple', 'pear']) assert.deepEqual(await r.taxOf(id), ['vat5', null])
  assert.deepEqual(await r.charged('coop-pear', 'coop', await r.variantOf('pear')), ['vat5'])
  // Clearing what is already clear is a no-op receipt.
  const again = await r.save('product.bulkEditProducts', {
    id: 'clear-again',
    products: await selected(['apple', 'pear']),
    field: 'organisationTaxId',
    value: '__clear__',
  })
  assert.equal(again.changedCount, 0)
  // History names each product's old → new tax, newest first.
  const history = (await r.call('product.listBulkEdits', { templateId: 'apple' })).rows as Row[]
  assert.deepEqual(
    history.map((row) => [row.name, row.value, row.before, row.after]),
    [
      ['SUA/0002', '', 'undeclared', null],
      ['SUA/0001', 'undeclared', null, 'undeclared'],
    ],
  )
  const page = (await (await r.app.client.get('/admin/product/templates/apple/context?lang=en')).json()) as {
    data: Row
  }
  assert.deepEqual(
    (page.data.bulkEdits as Row[]).map((row) => [row.field, row.changeLabel]),
    [
      ['Tax for organisations', 'Not declared → Same as the sales tax'],
      ['Tax for organisations', 'Same as the sales tax → Not declared'],
    ],
  )
})

test('bulk edit refuses the whole selection when one product cannot take the tax for organisations', async (t) => {
  const r = await seed(t)
  await r.save('product.saveRecord', {
    id: 'taxed',
    name: 'Taxed',
    type: 'goods',
    uomId: 'each',
    defaultCode: 'TAXED',
    listPrice: '100',
    taxId: 'vat5',
  })
  await r.save('product.saveRecord', {
    id: 'untaxed',
    name: 'Untaxed',
    type: 'goods',
    uomId: 'each',
    defaultCode: 'UNTAXED',
    listPrice: '100',
  })
  const selected = async () =>
    Promise.all(['taxed', 'untaxed'].map(async (id) => ({ id, revision: await r.revision(id) })))
  const before = await r.revision('taxed')
  const needs = await r.call('product.bulkEditProducts', {
    id: 'needs',
    products: await selected(),
    field: 'organisationTaxId',
    value: 'undeclared',
    locale: 'vi',
  })
  assert.equal(needs.ok, false)
  assert.equal((needs.errors as Row[])[0]!.code, 'product.error.bulk.organisationTaxNeedsTax')
  assert.deepEqual((needs.errors as Row[])[0]!.params, {
    product: 'UNTAXED',
    field: 'Thuế khi bán cho tổ chức',
  })
  // The product that could take it was rolled back with the rest, and no receipt was numbered.
  assert.deepEqual(await r.taxOf('taxed'), ['vat5', null])
  assert.equal(await r.revision('taxed'), before)
  assert.deepEqual((await r.call('product.listBulkEdits', { templateId: 'taxed' })).rows, [])
  const same = await r.call('product.bulkEditProducts', {
    id: 'same',
    products: [{ id: 'taxed', revision: before }],
    field: 'organisationTaxId',
    value: 'vat5',
    locale: 'en',
  })
  assert.equal((same.errors as Row[])[0]!.code, 'product.error.bulk.organisationTaxSame')
  assert.deepEqual(await r.taxOf('taxed'), ['vat5', null])
  // A purchase tax is refused as a value; a blank value is no request to clear.
  for (const value of ['input', ''])
    assert.equal(
      (
        await r.call('product.bulkEditProducts', {
          id: `bad-${value}`,
          products: [{ id: 'taxed', revision: before }],
          field: 'organisationTaxId',
          value,
        })
      ).ok,
      false,
    )
  assert.deepEqual(await r.taxOf('taxed'), ['vat5', null])
})

test('the tax for organisations stays accounting’s: a sales manager can neither import nor bulk edit it', async (t) => {
  const r = await seed(t)
  await r.save('account.setProductTax', { templateId: 'goods', taxId: 'vat5' })
  await r.app.fixture.call('user.syncRoleTemplates', {}, { actor: 'system:role-templates' })
  await r.fixture('user.createUser', {
    id: 'manager',
    login: 'manager',
    password: 'test-password',
    name: 'Manager',
    defaultCompanyId: 'acme',
  })
  await r.fixture('user.grantCompany', { id: 'manager-company', userId: 'manager', companyId: 'acme' })
  await r.fixture('user.assignRole', {
    id: 'manager-role',
    userId: 'manager',
    roleId: 'commerce.sales-manager',
  })
  const client = r.app.client.anonymous()
  await client.login({ login: 'manager', password: 'test-password' })
  const imported = (
    await client.call<Row>('product.importProducts', {
      id: 'manager-import',
      data: ['Product code\tTax for organisations', 'GOODS\tNot declared'].join('\n'),
      locale: 'en',
    })
  ).value
  assert.equal(imported.ok, false)
  assert.equal((imported.errors as Row[])[0]!.code, 'product.error.import.permission')
  // Named on the column that asked for it, not on the product code.
  assert.deepEqual((imported.errors as Row[])[0]!.params, { row: 2, column: 'Tax for organisations' })
  // The rest of the sheet remains theirs: a blank cell asks for nothing.
  const named = (
    await client.call<Row>('product.importProducts', {
      id: 'manager-name',
      data: ['Product code\tProduct name\tTax for organisations', 'GOODS\tRenamed\t'].join('\n'),
    })
  ).value
  assert.equal(named.ok, true, JSON.stringify(named))
  const context = (await client.call<Row>('product_backend.bulkContext', { products: ['goods'] })).value
  assert.ok(!((context.data as Row).fields as Row[]).some((row) => row.value === 'organisationTaxId'))
  const edited = (
    await client.call<Row>('product.bulkEditProducts', {
      id: 'manager-bulk',
      products: [{ id: 'goods', revision: await r.revision('goods') }],
      field: 'organisationTaxId',
      value: 'undeclared',
    })
  ).value
  assert.equal(edited.ok, false)
  assert.equal((edited.errors as Row[])[0]!.code, 'product.error.bulk.permission')
  assert.deepEqual(await r.taxOf('goods'), ['vat5', null])
})

test('whoever sets product tax may bulk edit the tax for organisations without editing products', async (t) => {
  const r = await seed(t)
  await r.save('account.setProductTax', { templateId: 'goods', taxId: 'vat5' })
  await r.fixture('user.createUser', {
    id: 'keeper',
    login: 'keeper',
    password: 'test-password',
    name: 'Tax keeper',
    defaultCompanyId: 'acme',
    superuser: false,
  })
  await r.fixture('user.grantCompany', { id: 'keeper-company', userId: 'keeper', companyId: 'acme' })
  await r.fixture('user.saveRole', { id: 'tax-keeper', name: 'Tax keeper' })
  // Product tax and bulk edit, but not the general product fields (`product.saveTemplate`).
  for (const fnKey of [
    'product.bulkEditProducts',
    'product.getTemplate',
    'account.setProductTax',
    'account.getProductTax',
    'product_backend.bulkContext',
  ])
    await r.fixture('user.grantFunction', { id: `tax-keeper:${fnKey}`, roleId: 'tax-keeper', fnKey })
  await r.fixture('user.assignRole', { id: 'keeper-role', userId: 'keeper', roleId: 'tax-keeper' })
  const client = r.app.client.anonymous()
  await client.login({ login: 'keeper', password: 'test-password' })
  const context = (await client.call<Row>('product_backend.bulkContext', { products: ['goods'] })).value
  assert.deepEqual(
    ((context.data as Row).fields as Row[]).map((row) => row.value),
    ['organisationTaxId'],
  )
  const edited = (
    await client.call<Row>('product.bulkEditProducts', {
      id: 'keeper-bulk',
      products: [{ id: 'goods', revision: await r.revision('goods') }],
      field: 'organisationTaxId',
      value: 'undeclared',
    })
  ).value
  assert.equal(edited.ok, true, JSON.stringify(edited))
  assert.deepEqual(await r.taxOf('goods'), ['vat5', 'undeclared'])
  // The sales tax itself stays a general product field.
  const general = (
    await client.call<Row>('product.bulkEditProducts', {
      id: 'keeper-general',
      products: [{ id: 'goods', revision: await r.revision('goods') }],
      field: 'listPrice',
      value: '5',
    })
  ).value
  assert.equal((general.errors as Row[])[0]!.code, 'product.error.bulk.permission')
})

test('a product editor without product tax can neither change nor lose the tax for organisations on either path', async (t) => {
  const r = await seed(t)
  await r.save('account.saveTax', {
    id: 'vat10',
    name: 'VAT 10%',
    typeTaxUse: 'sale',
    amountType: 'percent',
    amount: '10',
  })
  await r.save('account.setProductTax', {
    templateId: 'goods',
    taxId: 'vat5',
    organisationTaxId: 'undeclared',
  })
  await r.app.fixture.call('user.syncRoleTemplates', {}, { actor: 'system:role-templates' })
  await r.fixture('user.createUser', {
    id: 'editor',
    login: 'editor',
    password: 'test-password',
    name: 'Editor',
    defaultCompanyId: 'acme',
  })
  await r.fixture('user.grantCompany', { id: 'editor-company', userId: 'editor', companyId: 'acme' })
  // Product fields, the sales tax among them, but not `account.setProductTax`.
  await r.fixture('user.assignRole', {
    id: 'editor-role',
    userId: 'editor',
    roleId: 'commerce.sales-manager',
  })
  const client = r.app.client.anonymous()
  await client.login({ login: 'editor', password: 'test-password' })
  const call = async (fn: string, input: Row) => (await client.call<Row>(fn, input)).value
  const bulk = async (id: string, field: string, value: string) =>
    call('product.bulkEditProducts', {
      id,
      products: [{ id: 'goods', revision: await r.revision('goods') }],
      field,
      value,
    })
  // Bulk edit: the sales tax can change and the tax for organisations stays; there is no clearing it.
  assert.equal((await bulk('vat', 'taxId', 'vat10')).ok, true)
  assert.deepEqual(await r.taxOf('goods'), ['vat10', 'undeclared'])
  for (const value of ['', '__clear__']) {
    assert.equal((await bulk(`clear-${value}`, 'taxId', value)).ok, false)
    assert.deepEqual(await r.taxOf('goods'), ['vat10', 'undeclared'])
  }
  assert.equal((await bulk('org-clear', 'organisationTaxId', '__clear__')).ok, false)
  assert.deepEqual(await r.taxOf('goods'), ['vat10', 'undeclared'])
  // The import: a VAT cell changes the sales tax only, a blank one keeps both, the column is refused.
  const sheetOf = (header: string, row: string) => ['Product code\t' + header, 'GOODS\t' + row].join('\n')
  const vat = await call('product.importProducts', { id: 'editor-vat', data: sheetOf('VAT', 'VAT 5%') })
  assert.equal(vat.ok, true, JSON.stringify(vat))
  assert.deepEqual(await r.taxOf('goods'), ['vat5', 'undeclared'])
  const blank = await call('product.importProducts', {
    id: 'editor-blank',
    data: sheetOf('VAT\tTax for organisations', '\t'),
  })
  assert.equal(blank.ok, true, JSON.stringify(blank))
  assert.deepEqual(await r.taxOf('goods'), ['vat5', 'undeclared'])
  const column = await call('product.importProducts', {
    id: 'editor-column',
    data: sheetOf('Tax for organisations', 'VAT 10%'),
  })
  assert.equal((column.errors as Row[])[0]!.code, 'product.error.import.permission')
  // A sales tax equal to the held tax for organisations is refused rather than silently merging them.
  const merged = await call('product.importProducts', {
    id: 'editor-merge',
    data: sheetOf('VAT', 'Not declared'),
  })
  assert.equal((merged.errors as Row[])[0]!.code, 'product.error.import.organisationTaxSame')
  assert.deepEqual(await r.taxOf('goods'), ['vat5', 'undeclared'])
})
