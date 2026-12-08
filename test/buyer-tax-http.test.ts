// Tax by who buys: a product may keep a second tax for organisations, accounting marks the customers
// charged it, and a line asking for the product's tax takes the one for its order's customer.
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
  // A cooperative with a business tax code (TT99 C22 asks for one besides the invoice choice).
  await r.save('partner.savePartner', { id: 'coop', kind: 'company', name: 'Cooperative', vat: '0312345678' })
  await r.save('partner.grantRole', { id: 'coop-role', partnerId: 'coop', role: 'customer' })
  await r.save('sale.createOrder', { id: 'coop-order', partnerId: 'coop', warehouseId: 'wh' })
  const mark = async (partnerId: string, buyerTaxKind: string) => {
    const held = await r.call('sale.getCustomer', { id: partnerId })
    return r.call('sale.saveCustomerCredit', {
      partnerId,
      expectedRevision: held.revision,
      creditLimit: String(held.creditLimit ?? ''),
      buyerTaxKind,
    })
  }
  const grid = async (orderId: string, values: Row) => {
    const order = await r.call('sale.getOrder', { id: orderId })
    const result = await r.call('sale.applyLineGrid', {
      id: orderId,
      expectedRevision: order.revision,
      changes: {
        added: [{ id: `n${(order.lines as Row[]).length}`, index: (order.lines as Row[]).length, values }],
        updated: [],
        removed: [],
        order: null,
      },
    })
    assert.equal(result.ok, true, JSON.stringify(result))
  }
  const taxes = async (orderId: string) =>
    ((await r.call('sale.getOrder', { id: orderId })).lines as Row[]).map((line) => line.taxIds)
  const line = (taxId?: string) => ({
    productId: r.productId,
    productUomId: 'each',
    productUomQty: '10',
    priceUnit: '100',
    ...(taxId === undefined ? {} : { taxId }),
  })
  return { ...r, mark, grid, taxes, line }
}

test('a product keeps a second sale tax for organisations', async (t) => {
  const r = await seed(t)
  const set = (input: Row) => r.call('account.setProductTax', { templateId: 'goods', ...input })
  // It needs the product's own tax, differs from it and is a sale tax.
  assert.equal((await set({ organisationTaxId: 'undeclared' })).ok, false)
  assert.equal((await set({ taxId: 'vat5', organisationTaxId: 'vat5' })).ok, false)
  assert.equal((await set({ taxId: 'vat5', organisationTaxId: 'input' })).ok, false)
  assert.equal(await r.call('account.getProductTax', { templateId: 'goods' }), null)
  assert.equal((await set({ taxId: 'vat5', organisationTaxId: 'undeclared' })).ok, true)
  const held = async () => {
    const row = await r.call('account.getProductTax', { templateId: 'goods' })
    return [row?.taxId ?? null, row?.organisationTaxId ?? null]
  }
  assert.deepEqual(await held(), ['vat5', 'undeclared'])
  // A caller that only knows the sales tax leaves the second one as held; null clears it.
  assert.equal((await set({ taxId: 'vat5' })).ok, true)
  assert.deepEqual(await held(), ['vat5', 'undeclared'])
  assert.equal((await set({ taxId: 'vat5', organisationTaxId: null })).ok, true)
  assert.deepEqual(await held(), ['vat5', null])
  // The product page saves both with the record, and either alone.
  const page = async (input: Row) =>
    r.call('product.saveRecord', {
      id: 'goods',
      expectedRevisionId: (await r.call('product.getTemplate', { id: 'goods' })).revisionId,
      name: 'Goods',
      type: 'goods',
      defaultCode: 'GOODS',
      uomId: 'each',
      listPrice: '100',
      saleOk: true,
      ...input,
    })
  const paged = await page({ organisationTaxId: 'undeclared' })
  assert.equal(paged.ok, true, JSON.stringify(paged))
  assert.deepEqual(await held(), ['vat5', 'undeclared'])
  const same = await page({ taxId: 'vat5', organisationTaxId: 'vat5' })
  assert.equal(same.ok, false)
  // The page words the refusal by its key, so it reads in the viewer's language.
  assert.equal(((same.errors as Row[])[0] as Row).messageKey, 'account.error.organisationTaxSame')
  assert.deepEqual(await held(), ['vat5', 'undeclared'])
  assert.equal((await page({ organisationTaxId: null })).ok, true)
  assert.deepEqual(await held(), ['vat5', null])
  assert.equal((await page({ taxId: null, organisationTaxId: 'undeclared' })).ok, false)
  assert.deepEqual(await held(), ['vat5', null])
})

test('a catalogue editor may not clear the sales tax and with it the tax for organisations', async (t) => {
  const r = await seed(t)
  await r.save('account.setProductTax', {
    templateId: 'goods',
    taxId: 'vat5',
    organisationTaxId: 'undeclared',
  })
  await r.fixture('user.createUser', {
    id: 'editor',
    login: 'editor',
    password: 'test-password',
    name: 'Editor',
    defaultCompanyId: 'acme',
  })
  await r.fixture('user.grantCompany', { id: 'editor-acme', userId: 'editor', companyId: 'acme' })
  await r.fixture('user.saveRole', { id: 'editor-role', name: 'Editor' })
  for (const fnKey of ['product.getTemplate', 'product.saveTemplate', 'product.saveRecord'])
    await r.fixture('user.grantFunction', { id: `editor:${fnKey}`, roleId: 'editor-role', fnKey })
  await r.fixture('user.assignRole', { id: 'editor-role', userId: 'editor', roleId: 'editor-role' })
  const held = async () => {
    const row = (await r.fixture('account.getProductTax', { templateId: 'goods' })) as Row | null
    return [row?.taxId ?? null, row?.organisationTaxId ?? null]
  }
  await r.app.client.login({ login: 'editor', password: 'test-password' })
  const page = async (input: Row) =>
    r.call('product.saveRecord', {
      id: 'goods',
      expectedRevisionId: (await r.call('product.getTemplate', { id: 'goods' })).revisionId,
      name: 'Goods',
      type: 'goods',
      defaultCode: 'GOODS',
      uomId: 'each',
      listPrice: '100',
      saleOk: true,
      ...input,
    })
  // Clearing the sales tax would clear the organisations' tax too, which is accounting's to set.
  await assert.rejects(() => page({ taxId: null }), /organisationTaxId/)
  assert.deepEqual(await held(), ['vat5', 'undeclared'])
  // Once accounting has cleared the organisations' tax, the editor may clear the sales tax.
  await r.app.client.login({ login: 'owner', password: 'test-password' })
  await r.save('account.setProductTax', { templateId: 'goods', taxId: 'vat5', organisationTaxId: null })
  await r.app.client.login({ login: 'editor', password: 'test-password' })
  const cleared = await page({ taxId: null })
  assert.equal(cleared.ok, true, JSON.stringify(cleared))
  assert.deepEqual(await held(), [null, null])
})

test('accounting marks the customers charged the tax for organisations', async (t) => {
  const r = await seed(t)
  assert.equal((await r.call('sale.getCustomer', { id: 'coop' })).buyerTaxKind, 'standard')
  assert.equal((await r.mark('coop', 'household')).ok, false)
  assert.equal((await r.mark('coop', 'organisation')).ok, true)
  assert.equal((await r.call('sale.getCustomer', { id: 'coop' })).buyerTaxKind, 'organisation')
  assert.equal((await r.call('sale.getCustomer', { id: 'buyer' })).buyerTaxKind, 'standard')
  // The mark belongs to the company that set it.
  const elsewhere = await r.app.adapter!.all(
    `SELECT "companyId", "buyerTaxKind" FROM partner_company_terms WHERE "partnerId" = 'coop'`,
    [],
  )
  assert.deepEqual(
    elsewhere.map((row) => [row.companyId, row.buyerTaxKind]),
    [['acme', 'organisation']],
  )
  // Saving the credit terms without the mark keeps it; standard clears it.
  const held = await r.call('sale.getCustomer', { id: 'coop' })
  assert.equal(
    (
      await r.call('sale.saveCustomerCredit', {
        partnerId: 'coop',
        expectedRevision: held.revision,
        creditLimit: '500',
      })
    ).ok,
    true,
  )
  assert.equal((await r.call('sale.getCustomer', { id: 'coop' })).buyerTaxKind, 'organisation')
  assert.equal((await r.mark('coop', 'standard')).ok, true)
  assert.equal((await r.call('sale.getCustomer', { id: 'coop' })).buyerTaxKind, 'standard')
})

test('a grid line asking for the product’s tax takes the one for who buys', async (t) => {
  const r = await seed(t)
  await r.save('account.setProductTax', {
    templateId: 'goods',
    taxId: 'vat5',
    organisationTaxId: 'undeclared',
  })
  await r.save('sale.createOrder', { id: 'person-order', partnerId: 'buyer', warehouseId: 'wh' })
  assert.equal((await r.mark('coop', 'organisation')).ok, true)
  // The order shows which tax its customer is charged.
  const kind = async (id: string) => (await r.call('sale.getOrder', { id })).buyerTaxKind
  assert.deepEqual([await kind('coop-order'), await kind('person-order')], ['organisation', 'standard'])
  for (const id of ['coop-order', 'person-order']) {
    await r.grid(id, r.line('default'))
    // A tax someone chose, and no tax, are kept as posted.
    await r.grid(id, r.line('vat5'))
    await r.grid(id, r.line(''))
    await r.grid(id, r.line())
  }
  assert.deepEqual(await r.taxes('coop-order'), [['undeclared'], ['vat5'], [], []])
  assert.deepEqual(await r.taxes('person-order'), [['vat5'], ['vat5'], [], []])
  // 10 at 100: 5% for the person, nothing added for the organisation's line.
  const tax = async (id: string) => (await r.call('sale.getOrder', { id })).amountTax
  assert.deepEqual([await tax('person-order'), await tax('coop-order')], ['100', '50'])
  // A line already on the order moves back to the product's tax the same way.
  const order = await r.call('sale.getOrder', { id: 'coop-order' })
  const again = await r.call('sale.applyLineGrid', {
    id: 'coop-order',
    expectedRevision: order.revision,
    changes: {
      added: [],
      removed: [],
      order: null,
      updated: [{ id: (order.lines as Row[])[1]!.id, values: { taxId: 'default' } }],
    },
  })
  assert.equal(again.ok, true, JSON.stringify(again))
  assert.deepEqual((await r.taxes('coop-order'))[1], ['undeclared'])
  // A product with one tax charges it to everyone; one with none stays tax-free.
  await r.save('account.setProductTax', { templateId: 'goods', taxId: 'vat5', organisationTaxId: null })
  await r.grid('coop-order', r.line('default'))
  assert.deepEqual((await r.taxes('coop-order')).at(-1), ['vat5'])
  await r.save('account.setProductTax', { templateId: 'goods', taxId: null })
  await r.grid('coop-order', r.line('default'))
  assert.deepEqual((await r.taxes('coop-order')).at(-1), [])
})

test('lines the catalogue and a quotation template add take the tax for who buys', async (t) => {
  const r = await seed(t)
  await r.save('account.setProductTax', {
    templateId: 'goods',
    taxId: 'vat5',
    organisationTaxId: 'undeclared',
  })
  await r.save('sale.createOrder', { id: 'person-order', partnerId: 'buyer', warehouseId: 'wh' })
  assert.equal((await r.mark('coop', 'organisation')).ok, true)
  const revision = async (id: string) => (await r.call('sale.getOrder', { id })).revision
  for (const id of ['coop-order', 'person-order'])
    await r.save('sale.setCatalogueQuantity', {
      id,
      productId: r.productId,
      quantity: '10',
      expectedRevision: await revision(id),
    })
  assert.deepEqual(await r.taxes('coop-order'), [['undeclared']])
  assert.deepEqual(await r.taxes('person-order'), [['vat5']])
  // A template holds products, not taxes: applying it and appending it both resolve the buyer's tax.
  const template = await r.save('sale_template.saveTemplate', {
    id: 'quote',
    name: 'Quote',
    expectedRevision: 0,
    lines: [{ productId: r.productId, productUomId: 'each', productUomQty: '1' }],
    teamIds: [],
  })
  for (const [id, tax] of [
    ['coop-order', 'undeclared'],
    ['person-order', 'vat5'],
  ] as const) {
    await r.save('sale_template.applyQuotation', {
      id,
      templateId: 'quote',
      replace: true,
      expectedRevision: await revision(id),
      expectedTemplateRevision: template.revision,
    })
    assert.deepEqual(await r.taxes(id), [[tax]])
    // The applied line's section, kept as a section template, appends its product the same way.
    await r.save('sale.addLine', {
      id: `${id}-section`,
      orderId: id,
      displayType: 'section',
      name: `Section ${id}`,
      productUomQty: '0',
      sequence: 50,
    })
    const section = await r.save('sale_template.saveSection', {
      id,
      sectionId: `${id}-section`,
      expectedRevision: await revision(id),
      expectedTemplateRevision: 0,
    })
    const held = await r.call('sale_template.getTemplate', { id: section.id, manage: true })
    await r.save('sale_template.addSection', {
      id,
      templateId: section.id,
      expectedRevision: await revision(id),
      expectedTemplateRevision: held.revision,
    })
    assert.deepEqual((await r.taxes(id)).at(-1), [tax])
  }
  // Both template paths leave the product's tax automatic, so a later buyer change retaxes them (C23).
  const products = async () =>
    ((await r.call('sale.getOrder', { id: 'person-order' })).lines as Row[])
      .filter((line) => line.productId)
      .map((line) => [line.taxIds, line.priceUnit])
  const before = await products()
  assert.equal(before.length, 2)
  assert.ok(before.every(([taxIds]) => JSON.stringify(taxIds) === JSON.stringify(['vat5'])))
  const switched = await r.call('sale.setOrderBuyer', {
    id: 'person-order',
    expectedRevision: await revision('person-order'),
    partnerId: 'coop',
    invoiceToOrganisation: true,
  })
  assert.equal(switched.ok, true, JSON.stringify(switched))
  assert.deepEqual(
    await products(),
    before.map(([, priceUnit]) => [['undeclared'], priceUnit]),
  )
})

/** Stock in hand and the books an invoice of a sold order needs. */
async function books(r: Awaited<ReturnType<typeof seed>>) {
  await r.save('stock.configureProduct', { templateId: 'goods', isStorable: true, tracking: 'none' })
  await r.save('stock.saveLocation', { id: 'inventory', name: 'Inventory', usage: 'inventory' })
  await r.save('stock.adjustInventory', {
    id: 'opening',
    productId: r.productId,
    locationId: 'wh:stock',
    inventoryLocationId: 'inventory',
    countedQuantity: '100',
    productUomId: 'each',
  })
  for (const [id, accountType] of [
    ['revenue', 'income'],
    ['receivable', 'asset_receivable'],
    ['vatout', 'liability_current'],
  ])
    await r.save('account.saveAccount', { id, code: id, name: id, accountType })
  // 5% posts to an output tax account; the not-declared code keeps none (TT99 Appendix 2).
  await r.save('account.saveTax', {
    id: 'vat5',
    name: 'VAT 5%',
    typeTaxUse: 'sale',
    amountType: 'percent',
    amount: '5',
    accountId: 'vatout',
  })
  await r.save('account.saveJournal', { id: 'journal', name: 'Sales', code: 'SAL', type: 'sale' })
}

/** Deliver a confirmed order whole and post its invoice; the invoice id. */
async function invoiced(r: Awaited<ReturnType<typeof seed>>, orderId: string) {
  await r.save('sale.confirmOrder', { id: orderId })
  const move = ((await r.call('sale.getOrder', { id: orderId })).moves as Row[])[0]!
  await r.save('stock.confirmPicking', { id: `${orderId}:delivery` })
  await r.save('stock.reserveMove', { id: move.id })
  const picking = await r.call('stock.getPicking', { id: `${orderId}:delivery` })
  const picked = ((picking.moves as Row[])[0]!.lines as Row[])[0]!
  await r.save('stock.completePicking', {
    id: `${orderId}:delivery`,
    quantities: [
      { moveLineId: picked.id, quantity: Number(picked.quantity ?? picked.quantityReserved ?? 10) },
    ],
    createBackorder: false,
  })
  await r.save('sale.createInvoice', {
    id: `${orderId}-invoice`,
    orderId,
    journalId: 'journal',
    revenueAccountId: 'revenue',
    receivableAccountId: 'receivable',
  })
  await r.save('account.postMove', { id: `${orderId}-invoice` })
  return `${orderId}-invoice`
}

const json = (value: unknown) => (typeof value === 'string' ? JSON.parse(value) : value)
/** The taxes on a journal entry's product lines. */
async function productTaxes(r: Awaited<ReturnType<typeof seed>>, moveId: string) {
  const rows = await r.app.adapter!.all(
    'SELECT "moveId", "productId", "taxId", "taxIds" FROM account_move_line ORDER BY sequence',
  )
  // An invoice line keeps its tax in `taxId`; `taxIds` is the complete selection where a writer keeps it.
  return rows
    .filter((row) => row.moveId === moveId && row.productId)
    .map((row) => json(row.taxIds) ?? (row.taxId ? [row.taxId] : []))
}

test('TT99 C22: only a company with a business tax code taking the invoice in its name is taxed as one', async (t) => {
  const r = await seed(t)
  await r.save('account.setProductTax', {
    templateId: 'goods',
    taxId: 'vat5',
    organisationTaxId: 'undeclared',
  })
  // Every customer is marked an organisation: the mark alone no longer decides.
  for (const [id, kind, vat] of [
    ['household', 'person', '012345678901'],
    ['branch', 'company', '0312345678-001'],
    ['untaxed', 'company', null],
  ] as const) {
    await r.save('partner.savePartner', { id, kind, name: id, ...(vat ? { vat } : {}) })
    await r.save('partner.grantRole', { id: `${id}-role`, partnerId: id, role: 'customer' })
  }
  for (const id of ['coop', 'household', 'branch', 'untaxed'])
    assert.equal((await r.mark(id, 'organisation')).ok, true)
  await r.save('sale.createOrder', {
    id: 'coop-retail',
    partnerId: 'coop',
    warehouseId: 'wh',
    invoiceToOrganisation: false,
  })
  for (const id of ['household', 'branch', 'untaxed'])
    await r.save('sale.createOrder', { id: `${id}-order`, partnerId: id, warehouseId: 'wh' })
  const orders = ['coop-order', 'coop-retail', 'household-order', 'branch-order', 'untaxed-order']
  for (const id of orders) await r.grid(id, r.line('default'))
  const taxed = await Promise.all(orders.map(async (id) => (await r.taxes(id))[0]))
  // Only the cooperative and the company branch, invoiced in their names, take the code; a person's
  // 12-digit code, a company without one and the cooperative buying retail pay 5%.
  assert.deepEqual(taxed, [['undeclared'], ['vat5'], ['vat5'], ['undeclared'], ['vat5']])
  const facts = async (id: string) => {
    const order = await r.call('sale.getOrder', { id })
    return [order.invoiceToOrganisation, order.organisationBuyer]
  }
  assert.deepEqual(await facts('coop-order'), [true, true])
  assert.deepEqual(await facts('coop-retail'), [false, false])
  assert.deepEqual(await facts('untaxed-order'), [true, false])
  // C23: the same list price before tax for both buyers; only the tax and the total differ.
  const coop = await r.call('sale.getOrder', { id: 'coop-order' })
  const retail = await r.call('sale.getOrder', { id: 'coop-retail' })
  assert.deepEqual(
    [(coop.lines as Row[])[0]!.priceUnit, coop.amountUntaxed, coop.amountTax, coop.amountTotal],
    ['100', '1000', '0', '1000'],
  )
  assert.deepEqual(
    [(retail.lines as Row[])[0]!.priceUnit, retail.amountUntaxed, retail.amountTax, retail.amountTotal],
    ['100', '1000', '50', '1050'],
  )
  // A product with one tax (8% for cut fruit, gift baskets, delivery) charges it to every buyer.
  await r.save('account.saveTax', {
    id: 'vat8',
    name: 'VAT 8%',
    typeTaxUse: 'sale',
    amountType: 'percent',
    amount: '8',
  })
  await r.save('account.setProductTax', { templateId: 'goods', taxId: 'vat8', organisationTaxId: null })
  for (const id of ['coop-order', 'coop-retail']) await r.grid(id, r.line('default'))
  assert.deepEqual(
    [(await r.taxes('coop-order')).at(-1), (await r.taxes('coop-retail')).at(-1)],
    [['vat8'], ['vat8']],
  )
})

test('TT99 C23: changing a quotation’s buyer retaxes its product lines at the same price and keeps a chosen tax', async (t) => {
  const r = await seed(t)
  await r.save('account.setProductTax', {
    templateId: 'goods',
    taxId: 'vat5',
    organisationTaxId: 'undeclared',
  })
  await r.save('sale.createOrder', { id: 'quote', partnerId: 'buyer', warehouseId: 'wh' })
  await r.grid('quote', r.line('default'))
  await r.grid('quote', r.line('vat5'))
  const order = () => r.call('sale.getOrder', { id: 'quote' })
  const set = async (input: Row) =>
    r.call('sale.setOrderBuyer', { id: 'quote', expectedRevision: (await order()).revision, ...input })
  const before = await order()
  assert.equal((await set({ partnerId: 'coop', invoiceToOrganisation: true })).ok, true)
  const after = await order()
  assert.equal(after.partnerId, 'coop')
  assert.deepEqual(await r.taxes('quote'), [['undeclared'], ['vat5']])
  assert.deepEqual(
    (after.lines as Row[]).map((line) => line.priceUnit),
    (before.lines as Row[]).map((line) => line.priceUnit),
  )
  assert.equal(after.amountUntaxed, before.amountUntaxed)
  assert.deepEqual([before.amountTax, after.amountTax], ['100', '50'])
  // The same answer again changes nothing; a stale reader is refused and changes nothing either.
  const again = await set({ partnerId: 'coop', invoiceToOrganisation: true })
  assert.deepEqual([again.ok, again.duplicate], [true, true])
  const stale = await r.call('sale.setOrderBuyer', {
    id: 'quote',
    expectedRevision: before.revision,
    invoiceToOrganisation: false,
  })
  assert.equal(stale.ok, false)
  assert.equal((stale.errors as Row[])[0]!.messageKey, 'sale.error.orderChanged')
  assert.deepEqual(await r.taxes('quote'), [['undeclared'], ['vat5']])
  // Retail for the same cooperative: back to 5%. Saving the grid with the tax a line has keeps it the product's.
  assert.equal((await set({ invoiceToOrganisation: false })).ok, true)
  assert.deepEqual(await r.taxes('quote'), [['vat5'], ['vat5']])
  const held = await order()
  const kept = await r.call('sale.applyLineGrid', {
    id: 'quote',
    expectedRevision: held.revision,
    changes: {
      added: [],
      removed: [],
      order: null,
      updated: (held.lines as Row[]).map((line) => ({ id: line.id, values: { taxId: 'vat5' } })),
    },
  })
  assert.equal(kept.ok, true, JSON.stringify(kept))
  assert.equal((await set({ invoiceToOrganisation: true })).ok, true)
  assert.deepEqual(await r.taxes('quote'), [['undeclared'], ['vat5']])
  // A sold order keeps its buyer.
  await r.save('sale.confirmOrder', { id: 'quote' })
  const sold = await set({ invoiceToOrganisation: false })
  assert.equal((sold.errors as Row[])[0]!.messageKey, 'sale.error.buyerLocked')
  assert.deepEqual(await r.taxes('quote'), [['undeclared'], ['vat5']])
})

test('the invoice and its reversal carry the line’s tax for who buys', async (t) => {
  const r = await seed(t)
  await r.save('account.setProductTax', {
    templateId: 'goods',
    taxId: 'vat5',
    organisationTaxId: 'undeclared',
  })
  await books(r)
  assert.equal((await r.mark('coop', 'organisation')).ok, true)
  await r.save('sale.createOrder', { id: 'person', partnerId: 'buyer', warehouseId: 'wh' })
  for (const id of ['coop-order', 'person']) await r.grid(id, r.line('default'))
  assert.deepEqual([await r.taxes('coop-order'), await r.taxes('person')], [[['undeclared']], [['vat5']]])
  const coop = await invoiced(r, 'coop-order')
  const person = await invoiced(r, 'person')
  assert.deepEqual(await productTaxes(r, coop), [['undeclared']])
  assert.deepEqual(await productTaxes(r, person), [['vat5']])
  // The not-declared code posts no tax line: only revenue and the receivable.
  const lines = (await r.app.adapter!.all('SELECT "moveId", "accountId" FROM account_move_line')).filter(
    (row) => row.moveId === coop,
  )
  assert.deepEqual([...new Set(lines.map((row) => row.accountId))].sort(), ['receivable', 'revenue'])
  await r.save('account.reverseMove', { id: coop, reversalId: 'coop-return' })
  assert.deepEqual(await productTaxes(r, 'coop-return'), [['undeclared']])
})

test('TT99 C22/C23: a seller changes the buyer from the order page; the warehouse cannot', async (t) => {
  const r = await seed(t)
  assert.equal((await r.mark('coop', 'organisation')).ok, true)
  await r.app.fixture.call('user.syncRoleTemplates', {}, { actor: 'system:role-templates' })
  const login = async (roleId: string) => {
    const id = roleId.replace('commerce.', '')
    await r.fixture('user.createUser', {
      id,
      login: id,
      password: 'test-password',
      name: id,
      defaultCompanyId: 'acme',
    })
    await r.fixture('user.grantCompany', { id: `${id}-company`, userId: id, companyId: 'acme' })
    await r.fixture('user.assignRole', { id: `${id}-role`, userId: id, roleId })
    const client = r.app.client.anonymous()
    await client.login({ login: id, password: 'test-password' })
    return client
  }
  const context = async (lang: string) =>
    (await (await r.app.client.get(`/admin/sales/record/coop-order/context?lang=${lang}`)).json()) as {
      data: { permissions: Row; record: Row & { display: Row } }
      messages: Row
    }
  // The customer's mark chooses the invoice by default: a cooperative with its tax code is taxed as one.
  const marked = await context('vi')
  assert.equal(marked.data.permissions.setOrderBuyer, true)
  assert.equal(marked.data.record.invoiceToOrganisation, true)
  assert.equal(marked.data.record.organisationBuyer, true)
  assert.equal(marked.data.record.display.invoiceTo, 'Doanh nghiệp/HTX')
  assert.equal(marked.data.record.display.buyerTax, 'Thuế bán cho tổ chức')
  assert.equal(marked.messages['sale_backend.buyer.action'], 'Người mua & hoá đơn')
  for (const [roleId, status] of [
    ['commerce.warehouse-operator', 403],
    ['commerce.sales-representative', 200],
  ] as const) {
    const client = await login(roleId)
    // The page posts its commands with an idempotency key.
    const response = await client.request('/_ket/fn/sale.setOrderBuyer', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': `${roleId}-buyer` },
      body: JSON.stringify({
        id: 'coop-order',
        expectedRevision: Number((await r.call('sale.getOrder', { id: 'coop-order' })).revision),
        invoiceToOrganisation: false,
      }),
    })
    assert.equal(response.status, status, roleId)
  }
  // A retail invoice for the same cooperative: the ordinary tax, said on the order card.
  const retail = await context('en')
  assert.equal(retail.data.record.invoiceToOrganisation, false)
  assert.equal(retail.data.record.organisationBuyer, false)
  assert.equal(retail.data.record.display.invoiceTo, 'Person or household business')
  assert.equal(retail.data.record.display.buyerTax, null)
  // Asking the invoice in the name of a company without a business tax code says it cannot be taxed as one.
  await r.save('partner.savePartner', { id: 'coop', kind: 'company', name: 'Cooperative', vat: '' })
  const order = await r.call('sale.getOrder', { id: 'coop-order' })
  const asked = await r.call('sale.setOrderBuyer', {
    id: 'coop-order',
    expectedRevision: order.revision,
    invoiceToOrganisation: true,
  })
  assert.equal(asked.ok, true, JSON.stringify(asked))
  const missing = await context('en')
  assert.equal(missing.data.record.organisationBuyer, false)
  assert.equal(
    missing.data.record.display.buyerTax,
    'Invoice asked in a business name, but the customer has no business tax code: standard tax',
  )
})
