// TT99 C22 at the counter: a POS order taxes an organisation only when the customer is a company
// with a business tax code AND the invoice is issued in its name. The choice defaults to the
// customer's mark, changes until payment starts, retaxes the product's lines at the same price
// (C23), and the posted invoice carries each line's tax. Runs on PostgreSQL with KET_COMMERCE_PG.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { Row } from '@ketvietlab/ketjs'
import { setup } from './fixtures/sale/commerce.ts'

async function counter(t: TestContext) {
  const r = await setup(t, { taxPriceMode: 'excluded' })
  for (const [id, code, accountType] of [
    ['revenue', '511', 'income'],
    ['receivable', '131', 'asset_receivable'],
    ['cash', '111', 'asset_cash'],
    ['output-vat', '3331', 'liability_current'],
  ])
    await r.save('account.saveAccount', { id, code, name: id, accountType })
  await r.save('account.saveJournal', { id: 'sales', name: 'Sales', code: 'SAL', type: 'sale' })
  await r.save('account.saveJournal', {
    id: 'cash-journal',
    name: 'Cash',
    code: 'CSH',
    type: 'cash',
    defaultAccountId: 'cash',
  })
  for (const [id, name, amount] of [
    ['vat5', 'VAT 5%', '5'],
    ['vat8', 'VAT 8%', '8'],
    ['undeclared', 'KKKNT', '0'],
  ])
    await r.save('account.saveTax', { id, name, typeTaxUse: 'sale', amountType: 'percent', amount })
  // Fresh fruit: 5% to a person, not declared (KKKNT) to an organisation. A service keeps the
  // counter free of stock; the tax does not depend on it.
  for (const [id, name, taxId, organisationTaxId] of [
    ['fruit', 'Fresh fruit', 'vat5', 'undeclared'],
    ['delivery', 'Delivery', 'vat8', null],
  ] as const) {
    await r.save('product.saveRecord', {
      id,
      name,
      type: 'service',
      defaultCode: id.toUpperCase(),
      uomId: 'each',
      listPrice: '100000',
      saleOk: true,
    })
    await r.save('account.setProductTax', {
      templateId: id,
      taxId,
      ...(organisationTaxId ? { organisationTaxId } : {}),
    })
  }
  const variant = async (templateId: string) =>
    String(((await r.call('product.listVariants', { templateId })) as unknown as Row[])[0]!.id)
  const fruit = await variant('fruit')
  const delivery = await variant('delivery')
  await r.save('pos.saveConfig', {
    id: 'shop',
    name: 'Shop',
    warehouseId: 'wh',
    salesJournalId: 'sales',
    revenueAccountId: 'revenue',
    receivableAccountId: 'receivable',
    taxAccountId: 'output-vat',
  })
  await r.save('pos.savePaymentMethod', {
    id: 'cash-method',
    name: 'Cash',
    journalId: 'cash-journal',
    isCash: true,
  })
  await r.save('pos.linkPaymentMethod', { id: 'shop:cash', configId: 'shop', paymentMethodId: 'cash-method' })
  await r.save('pos.createSession', { id: 'shift', configId: 'shop', userId: 'owner' })
  await r.save('pos.openSession', { id: 'shift' })

  // Customers: a cooperative with a business tax code, marked as an organisation; a household
  // business with a person's 12-digit code, marked the same; and a person.
  const customer = async (id: string, kind: string, vat: string | null, organisation: boolean) => {
    await r.save('partner.savePartner', { id, kind, name: id, ...(vat ? { vat } : {}) })
    await r.save('partner.grantRole', { id: `${id}-role`, partnerId: id, role: 'customer' })
    if (organisation) {
      const held = await r.call('sale.getCustomer', { id })
      await r.save('sale.saveCustomerCredit', {
        partnerId: id,
        expectedRevision: held.revision,
        creditLimit: String(held.creditLimit ?? ''),
        buyerTaxKind: 'organisation',
      })
    }
  }
  await customer('coop', 'company', '0312345678', true)
  await customer('household', 'company', '079123456789', true)
  await customer('walker', 'person', null, false)

  const order = (id: string) => r.call('pos.getOrder', { id })
  const open = async (id: string, input: Row = {}) => {
    await r.save('pos.createOrder', { id, sessionId: 'shift', ...input })
    await r.save('pos.addLine', {
      id: `${id}-fruit`,
      orderId: id,
      productId: fruit,
      productUomId: 'each',
      qty: '2',
      expectedRevision: Number((await order(id)).revision),
    })
  }
  const taxes = async (id: string) =>
    Object.fromEntries(
      ((await order(id)).lines as Row[]).map((line) => [String(line.id).replace(`${id}-`, ''), line.taxIds]),
    )
  const buyer = async (id: string, input: Row) =>
    r.call('pos.updateOrder', { id, expectedRevision: Number((await order(id)).revision), ...input })
  return { ...r, fruit, delivery, order, open, taxes, buyer }
}

test('a business taking the invoice in its name pays the tax for organisations; otherwise the standard tax', async (t) => {
  const r = await counter(t)
  // The cooperative's mark chooses the business invoice by default: KKKNT, no tax amount.
  await r.open('coop-sale', { partnerId: 'coop' })
  let held = await r.order('coop-sale')
  assert.equal(held.invoiceToOrganisation, null)
  assert.equal(held.invoiceToOrganisationInForce, true)
  assert.equal(held.organisationBuyer, true)
  assert.deepEqual(await r.taxes('coop-sale'), { fruit: ['undeclared'] })
  assert.equal(held.amountTotal, '200000')

  // The same customer without the business invoice: 5%, at the same price (C23).
  assert.equal((await r.buyer('coop-sale', { invoiceToOrganisation: false })).ok, true)
  held = await r.order('coop-sale')
  assert.equal(held.organisationBuyer, false)
  assert.deepEqual(await r.taxes('coop-sale'), { fruit: ['vat5'] })
  assert.equal(((held.lines as Row[])[0] as Row).priceUnit, '100000')
  assert.equal(held.amountTotal, '210000')

  // And back again.
  assert.equal((await r.buyer('coop-sale', { invoiceToOrganisation: true })).ok, true)
  assert.deepEqual(await r.taxes('coop-sale'), { fruit: ['undeclared'] })
  assert.equal((await r.order('coop-sale')).amountTotal, '200000')

  // A household business with a person's code is not an organisation, even asked for one.
  await r.open('household-sale', { partnerId: 'household', invoiceToOrganisation: true })
  held = await r.order('household-sale')
  assert.equal(held.organisationBuyer, false)
  assert.deepEqual(await r.taxes('household-sale'), { fruit: ['vat5'] })

  // A person, and a walk-in sale with no customer, pay 5%.
  await r.open('person-sale', { partnerId: 'walker', invoiceToOrganisation: true })
  assert.deepEqual(await r.taxes('person-sale'), { fruit: ['vat5'] })
  await r.open('walk-in')
  assert.deepEqual(await r.taxes('walk-in'), { fruit: ['vat5'] })

  // Choosing the cooperative on a walk-in order follows its mark and retaxes the line.
  assert.equal((await r.buyer('walk-in', { partnerId: 'coop' })).ok, true)
  assert.deepEqual(await r.taxes('walk-in'), { fruit: ['undeclared'] })
})

test('the 8% group keeps its tax for any buyer, and a tax someone chose stays', async (t) => {
  const r = await counter(t)
  await r.open('mixed', { partnerId: 'coop', invoiceToOrganisation: false })
  await r.save('pos.addLine', {
    id: 'mixed-delivery',
    orderId: 'mixed',
    productId: r.delivery,
    productUomId: 'each',
    qty: '1',
    expectedRevision: Number((await r.order('mixed')).revision),
  })
  await r.save('pos.addLine', {
    id: 'mixed-chosen',
    orderId: 'mixed',
    productId: r.fruit,
    productUomId: 'each',
    qty: '1',
    taxIds: ['vat5'],
    expectedRevision: Number((await r.order('mixed')).revision),
  })
  assert.deepEqual(await r.taxes('mixed'), { fruit: ['vat5'], delivery: ['vat8'], chosen: ['vat5'] })
  assert.equal((await r.buyer('mixed', { invoiceToOrganisation: true })).ok, true)
  assert.deepEqual(await r.taxes('mixed'), { fruit: ['undeclared'], delivery: ['vat8'], chosen: ['vat5'] })
})

test('the buyer is fixed once payment starts, and the posted invoice carries the line tax and the buyer', async (t) => {
  const r = await counter(t)
  await r.open('paid', { partnerId: 'coop' })
  const total = String((await r.order('paid')).amountTotal)
  await r.save('pos.addPayment', {
    id: 'paid-cash',
    orderId: 'paid',
    paymentMethodId: 'cash-method',
    tenderedAmount: total,
    expectedRevision: Number((await r.order('paid')).revision),
  })
  const refused = await r.buyer('paid', { invoiceToOrganisation: false })
  assert.equal(refused.ok, false)
  assert.equal(((refused.errors as Row[])[0] as Row).field, 'partnerId')
  assert.deepEqual(await r.taxes('paid'), { fruit: ['undeclared'] })

  await r.save('pos.validateOrder', {
    id: 'paid',
    expectedRevision: Number((await r.order('paid')).revision),
  })
  const sold = await r.order('paid')
  assert.equal(sold.state, 'paid')
  const move = await r.call('account.getMove', { id: sold.accountMoveId })
  assert.equal(move.moveType, 'out_invoice')
  assert.equal(move.partnerId, 'coop')
  const lines = move.lines as Row[]
  const fruit = lines.find((line) => line.productId === r.fruit) as Row
  assert.equal(fruit.taxId, 'undeclared')
  // KKKNT posts no tax line: only revenue and the receivable.
  assert.equal(
    lines.some((line) => line.accountId === 'output-vat'),
    false,
  )
})
