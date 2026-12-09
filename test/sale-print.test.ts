import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Row } from '@ketvietlab/ketjs'
import { compileReportTemplate, renderReportHtml } from '@ketvietlab/ketjs/pdf'
import { REPORT_FILTERS } from '../packages/ketsuite/src/modules/report/routes.ts'
import sale from '../packages/ketsuite/src/modules/sale/index.ts'
import { discountTotal, reports, taxRows } from '../packages/ketsuite/src/modules/sale/report/reports.ts'
import { setup } from './fixtures/sale/commerce.ts'

// #2322: what a printed quotation or sales order adds up to, and who may print it.

const html = (name: string, data: Row, locale: 'vi' | 'en') =>
  renderReportHtml(
    compileReportTemplate(reports[name]!.template!, {
      translate: (key: string) => String(sale.messages?.[locale]?.[key.replace(/^sale\./u, '')] ?? key),
      filters: REPORT_FILTERS(locale),
    }).render(data),
  )

async function taxed(t: Parameters<typeof setup>[0]) {
  const r = await setup(t)
  await r.save('account.saveAccount', {
    id: 'vat-out',
    code: '33311',
    name: 'Thuế GTGT đầu ra',
    accountType: 'liability_current',
  })
  for (const [id, name, amount] of [
    ['vat8', 'GTGT 8%', '8'],
    ['vat10', 'GTGT 10%', '10'],
    ['vat5', 'GTGT 5%', '5'],
  ] as const)
    await r.save('account.saveTax', {
      id,
      name,
      typeTaxUse: 'sale',
      amountType: 'percent',
      amount,
      accountId: 'vat-out',
    })
  const line = (id: string, sequence: number, input: Row) =>
    r.save('sale.addLine', {
      id,
      orderId: 'order',
      productId: r.productId,
      productUomId: 'each',
      sequence,
      ...input,
    })
  await r.save('sale.addLine', {
    id: 'main',
    orderId: 'order',
    displayType: 'section',
    name: 'Hàng chính',
    sequence: 10,
    productUomQty: '0',
  })
  await line('a', 20, { productUomQty: '2', priceUnit: '1000', discount: '10', taxIds: ['vat8'] })
  await line('b', 30, { productUomQty: '1', priceUnit: '500', taxIds: ['vat10'] })
  await r.save('sale.addLine', {
    id: 'extras',
    orderId: 'order',
    displayType: 'section',
    name: 'Phụ kiện',
    sequence: 40,
    productUomQty: '0',
  })
  await line('c', 50, { productUomQty: '1', priceUnit: '300', taxIds: ['vat10'] })
  // A code used only on the unchosen optional rows: it takes nothing and must not print.
  await line('d', 60, { productUomQty: '1', priceUnit: '200', taxIds: ['vat5'] })
  const before = await r.call('sale.getOrder', { id: 'order' })
  await r.save('sale.setOptionalSections', {
    id: 'order',
    sectionIds: ['extras'],
    expectedRevision: before.revision,
  })
  return r
}

test('a printed quotation totals each section, leaves unchosen optional rows out and lists tax per code', async (t) => {
  const r = await taxed(t)
  const data = await r.call('sale.getQuotationReport', { id: 'order' })
  const subtotals = (data.blocks as Row[]).filter((block) => block.kind === 'subtotal')
  assert.deepEqual(
    subtotals.map((block) => [block.name, Number(block.amount)]),
    [
      ['Hàng chính', 2300],
      ['Phụ kiện', 0],
    ],
  )
  assert.equal(Number(data.amountUntaxed), 2300, 'the optional row at quantity 0 is not in the total (D25)')
  assert.deepEqual(
    (data.taxes as Row[]).map((tax) => [tax.name, Number(tax.amount)]),
    [
      ['GTGT 8%', 144],
      ['GTGT 10%', 50],
    ],
    'GTGT 5% sits only on an unchosen optional row, so it prints no zero row',
  )
  assert.equal(Number(data.amountTax), 194)
  assert.equal(Number(data.amountTotal), 2494)
  assert.equal(data.discountTotal, null)
  for (const locale of ['vi', 'en'] as const) {
    const page = html('quotation', data, locale)
    assert.match(page, locale === 'vi' ? /Cộng nhóm · Hàng chính/ : /Section subtotal · Hàng chính/)
    assert.match(page, /GTGT 8% · /)
    assert.match(page, /GTGT 10% · /)
    assert.doesNotMatch(page, /GTGT 5%/)
    assert.match(page, locale === 'vi' ? /BÁO GIÁ/ : /QUOTATION/i)
  }
})

test('an order-level discount prints after the section subtotal and reconciles with the untaxed total', async (t) => {
  const r = await taxed(t)
  const before = await r.call('sale.getOrder', { id: 'order' })
  await r.save('sale.applyDiscount', {
    id: 'order',
    expectedRevision: before.revision,
    mode: 'order_percent',
    value: '10',
  })
  const data = await r.call('sale.getQuotationReport', { id: 'order' })
  const scale = (value: unknown) => Math.round(Number(value) * 100)
  assert.ok(Number(data.discountTotal) < 0, 'a discount row is summed as a negative amount')
  assert.equal(scale(data.itemsTotal) + scale(data.discountTotal), scale(data.amountUntaxed))
  const taxes = data.taxes as Row[]
  assert.ok(
    taxes.every((tax) => tax.name),
    'every tax keeps its code',
  )
  assert.equal(
    taxes.reduce((sum, tax) => sum + scale(tax.amount), 0),
    scale(data.amountTax),
    'the tax rows add up to the order tax',
  )
  // Section subtotals cover their own rows only: the discount is not charged to the last section.
  const blocks = data.blocks as Row[]
  assert.deepEqual(
    blocks.filter((block) => block.kind === 'subtotal').map((block) => [block.name, Number(block.amount)]),
    [
      ['Hàng chính', 2300],
      ['Phụ kiện', 0],
    ],
  )
  assert.equal(blocks.at(-1)!.kind, 'lines', 'the discount rows print after the last subtotal')
  const page = html('quotation', data, 'vi')
  assert.match(page, /Tiền hàng · /)
  assert.match(page, /Chiết khấu · /)
})

test('the proforma estimate names itself and says it cannot issue an invoice, the other documents do not', async (t) => {
  const r = await taxed(t)
  await r.save('sale.sendQuotation', { id: 'order' })
  const proforma = await r.call('sale.getProformaReport', { id: 'order' })
  const quotation = await r.call('sale.getQuotationReport', { id: 'order' })
  const vi = html('proforma', proforma, 'vi')
  assert.match(vi, /PHIẾU TẠM TÍNH/)
  assert.match(vi, /Phiếu tạm tính, không có giá trị xuất hoá đơn/)
  const en = html('proforma', proforma, 'en')
  assert.match(en, /PROFORMA ESTIMATE/)
  assert.match(en, /not valid for issuing an invoice/)
  assert.doesNotMatch(html('quotation', quotation, 'vi'), /không có giá trị xuất hoá đơn/)
})

test('a cancelled order prints as a quotation and never as a sales order', async (t) => {
  const r = await taxed(t)
  await r.save('sale.cancelOrder', { id: 'order' })
  const data = await r.call('sale.getQuotationReport', { id: 'order' })
  assert.equal((await r.call('sale.getOrder', { id: 'order' })).state, 'cancel')
  assert.equal(Number(data.amountTotal), 2494)
  assert.match(html('quotation', data, 'vi'), /BÁO GIÁ/)
  assert.equal(await r.call('sale.getSalesOrderReport', { id: 'order' }), null)
  assert.equal(await r.call('sale.getProformaReport', { id: 'order' }), null)
})

test('tax rows fall back to the order tax when line evidence cannot account for it', () => {
  const line = (taxes: Row[] | null, subtotal: string, incl: string | null): Row => ({
    priceSubtotal: subtotal,
    priceSubtotalIncl: incl,
    taxEvidence: taxes ? { taxes } : null,
  })
  const vat = (share: string) => ({ id: 'vat8', name: 'GTGT 8%', share })
  // Stale evidence on a line with one code: the line's own tax goes to that code.
  assert.deepEqual(taxRows([line([vat('7')], '100', '108')], '8', 0), [{ name: 'GTGT 8%', amount: '8' }])
  // A line written before the inclusive total was stored cannot be split by code.
  assert.deepEqual(taxRows([line(null, '100', null)], '8', 0), [{ name: null, amount: '8' }])
  // Codes that disagree with the order's own tax never print.
  assert.deepEqual(taxRows([line([vat('8')], '100', '108')], '9', 0), [{ name: null, amount: '9' }])
  // A code whose share is zero is left out; the codes that took tax still print.
  assert.deepEqual(
    taxRows(
      [line([vat('8')], '100', '108'), line([{ id: 'vat5', name: 'GTGT 5%', share: '0' }], '0', '0')],
      '8',
      0,
    ),
    [{ name: 'GTGT 8%', amount: '8' }],
  )
  // An untaxed order prints one zero tax row.
  assert.deepEqual(taxRows([line([], '100', '100')], '0', 0), [{ name: null, amount: '0' }])
})

test('Print opens an A4 PDF for a reader with the report grant and refuses one without sale access', async (t) => {
  const r = await taxed(t)
  const pdf = async (client: typeof r.app.client, path: string) => {
    const response = await client.get(path)
    return {
      status: response.status,
      type: response.headers.get('content-type'),
      head: Buffer.from(new Uint8Array(await response.arrayBuffer()))
        .subarray(0, 8)
        .toString('latin1'),
    }
  }
  const owner = await pdf(r.app.client, '/reports/sale.quotation/order?lang=vi')
  assert.equal(owner.status, 200)
  assert.equal(owner.type, 'application/pdf')
  assert.ok(owner.head.startsWith('%PDF-'))
  assert.equal((await pdf(r.app.client, '/reports/sale.salesOrder/order?lang=vi')).status, 404)

  // The commands that open it: the quotation list's Print column and the order's Print menu.
  const list = await (
    await r.app.client.request('/admin/sales/quotations/read?lang=vi', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ href: '/admin/sales/quotations?lang=vi' }),
    })
  ).text()
  assert.match(list, /"printHref": "\/reports\/sale\.quotation\/order/)
  const context = await (await r.app.client.get('/admin/sales/record/order/context?lang=vi')).text()
  assert.match(context, /\/reports\/sale\.quotation\/order\?lang=vi/)

  await r.app.fixture.call('user.syncRoleTemplates', {}, { actor: 'system:role-templates' })
  for (const [login, roleId] of [
    ['manager', 'commerce.sales-manager'],
    ['warehouse', 'commerce.warehouse-operator'],
    ['rep', 'commerce.sales-representative'],
  ] as const) {
    await r.fixture('user.createUser', {
      id: login,
      login,
      password: 'test-password',
      name: login,
      defaultCompanyId: 'acme',
    })
    await r.fixture('user.grantCompany', { id: `${login}-acme`, userId: login, companyId: 'acme' })
    const assigned = await r.fixture('user.assignRole', { id: `${login}-role`, userId: login, roleId })
    assert.equal(assigned.ok, true, JSON.stringify(assigned))
  }
  const manager = r.app.client.anonymous()
  await manager.login({ login: 'manager', password: 'test-password' })
  assert.equal((await pdf(manager, '/reports/sale.quotation/order?lang=en')).status, 200)
  const warehouse = r.app.client.anonymous()
  await warehouse.login({ login: 'warehouse', password: 'test-password' })
  const refused = await pdf(warehouse, '/reports/sale.quotation/order?lang=vi')
  assert.equal(refused.status, 403)
  assert.notEqual(refused.type, 'application/pdf')
  // `sale.report` is a bundle of its own: a sales representative reads the list but holds
  // no print grant today, so the list offers no Print and the route refuses the same way.
  const rep = r.app.client.anonymous()
  await rep.login({ login: 'rep', password: 'test-password' })
  const repList = await rep.get('/admin/sales/quotations?lang=vi')
  assert.equal(repList.status, 200)
  assert.doesNotMatch(await repList.text(), /\/reports\/sale\.quotation/)
  assert.equal((await pdf(rep, '/reports/sale.quotation/order?lang=vi')).status, 403)
})

test('a free-product reward prints as its own row but adds no Goods/Discount pair', async (t) => {
  const r = await taxed(t)
  const data = await r.call('sale.getQuotationReport', { id: 'order' })
  const reward: Row = { lineKind: 'reward', name: 'Quà tặng', priceSubtotal: '0', priceSubtotalIncl: '0' }
  const lines = [...(data.lines as Row[]).filter((line) => !line.displayType), reward]
  assert.equal(discountTotal(lines, 0), null, 'a reward that takes nothing off sums to no discount')
  assert.equal(discountTotal([...lines, { lineKind: 'discount', priceSubtotal: '-230' }], 0), '-230')
  const page = html('quotation', { ...data, discountTotal: discountTotal(lines, 0) }, 'vi')
  assert.doesNotMatch(page, /Tiền hàng · /)
  assert.doesNotMatch(page, /Chiết khấu · /)
})
