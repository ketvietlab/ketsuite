// Vendor bill matching (#1737): a vendor bill drafted from a purchase order is compared with the
// order when it is posted, over real HTTP on the Commerce deployment.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { Row } from '@ketvietlab/ketjs'
import { createCommerceTestDeployment as createTestDeployment } from './commerce-test-deployment.ts'
import { createCommerceDeployment } from '../packages/ketsuite/src/deployment.ts'
import { openStore } from '../apps/ketsuite/config.ts'

const ketsuite = createCommerceDeployment(openStore)
/** Without the renderer's hydration markers, so markup reads as its text. */

async function boot(
  t: TestContext,
  received = '2',
  taxPriceMode?: 'included' | 'excluded',
  changeBeforeBill = true,
) {
  const e2e = await createTestDeployment(ketsuite, { worker: false })
  t.after(() => e2e.close())
  const scope = { company: 'acme', branches: null }
  const fixture = (name: string, input: Record<string, unknown>) => e2e.fixture.call(name, input, { scope })
  await fixture('partner.savePartner', { id: 'acme-party', kind: 'company', name: 'ACME' })
  await fixture('partner.savePartner', { id: 'vendor', kind: 'company', name: 'Nhà cung cấp ABC' })
  await fixture('company.saveCompany', { id: 'acme', partnerId: 'acme-party', currency: 'VND' })
  await fixture('user.createUser', {
    id: 'admin',
    login: 'admin',
    password: 'correct horse',
    name: 'Administrator',
    defaultCompanyId: 'acme',
    superuser: true,
  })
  await fixture('user.grantCompany', { id: 'admin:acme', userId: 'admin', companyId: 'acme' })
  await e2e.client.login({ login: 'admin', password: 'correct horse' })
  const call = async <T = Row>(name: string, input: Record<string, unknown> = {}) =>
    (await e2e.client.call<T>(name, input)).value
  await call('uom.saveUnit', { id: 'unit', name: 'Đơn vị', relativeFactor: '1' })
  await call('product.saveTemplate', {
    id: 'goods',
    name: 'Bàn làm việc',
    type: 'goods',
    uomId: 'unit',
    listPrice: '2000000',
    purchaseOk: true,
  })
  await call('product.saveVariant', {
    id: 'desk',
    templateId: 'goods',
    defaultCode: 'BAN-01',
    combinationKey: '',
  })
  await call('stock.configureProduct', { templateId: 'goods', isStorable: true, tracking: 'none' })
  await call('stock.saveLocation', { id: 'supplier', name: 'Nhà cung cấp', usage: 'supplier' })
  await call('stock.saveLocation', { id: 'stock', name: 'Kho chính', usage: 'internal' })
  await call('stock.savePickingType', {
    id: 'incoming',
    name: 'Nhập hàng',
    code: 'incoming',
    defaultLocationSrcId: 'supplier',
    defaultLocationDestId: 'stock',
  })
  for (const [id, code, name, accountType] of [
    ['expense', '6421', 'Chi phí mua hàng', 'expense'],
    ['payable', '331', 'Phải trả nhà cung cấp', 'liability_payable'],
    ['tax', '1331', 'Thuế GTGT được khấu trừ', 'asset_current'],
  ])
    await call('account.saveAccount', { id, code, name, accountType })
  await call('account.saveJournal', {
    id: 'purchase-journal',
    name: 'Mua hàng',
    code: 'PUR',
    type: 'purchase',
  })
  await call('account.saveTax', {
    id: 'vat10',
    name: 'GTGT 10%',
    typeTaxUse: 'purchase',
    amountType: 'percent',
    amount: '10',
  })
  if (taxPriceMode) await call('account.saveDefaults', { taxPriceMode })
  // Two desks ordered at 1.500.000 less 5% (1.425.000 net), `received` of them received, then billed.
  await call('purchase.createOrder', {
    id: 'po-1',
    partnerId: 'vendor',
    pickingTypeId: 'incoming',
    dateOrder: '2026-08-20T00:00:00.000Z',
  })
  await call('purchase.addLine', {
    id: 'po-1:line',
    orderId: 'po-1',
    productId: 'desk',
    productQty: '2',
    productUomId: 'unit',
    priceUnit: '1500000',
    discount: '5',
    taxId: 'vat10',
  })
  await call('purchase.confirmOrder', { id: 'po-1' })
  await call('stock.confirmPicking', { id: 'po-1:receipt' })
  await call('stock.saveMoveLine', {
    id: 'receipt-line',
    moveId: 'po-1:line:receipt',
    quantity: received,
    picked: true,
  })
  await call('stock.completePicking', {
    id: 'po-1:receipt',
    ...(received === '2' ? {} : { createBackorder: false }),
  })
  await call('purchase.syncReceipts', { id: 'po-1' })
  const bill = (id: string) =>
    call('purchase.createVendorBill', {
      id,
      orderId: 'po-1',
      journalId: 'purchase-journal',
      expenseAccountId: 'expense',
      payableAccountId: 'payable',
      taxAccountId: 'tax',
    })
  if (taxPriceMode && changeBeforeBill)
    await call('account.saveDefaults', {
      taxPriceMode: taxPriceMode === 'included' ? 'excluded' : 'included',
    })
  await bill('bill-1')
  // What an accountant typing the vendor's figures into the draft would write.
  const edit = (id: string, values: { quantity?: string; priceUnit?: string }) =>
    e2e.adapter!.exec(
      `UPDATE account_move_line SET ${Object.entries(values)
        .map(([key, value]) => `"${key}" = '${value}'`)
        .join(', ')} WHERE "moveId" = '${id}' AND "productId" IS NOT NULL`,
    )
  const post = (id: string) => call('account.postMove', { id })
  const match = (id = 'bill-1') => call('purchase.getBillMatch', { id })
  const tolerance = async (value: string) => {
    const config = await call('purchase.getConfiguration')
    return call('purchase.saveConfiguration', { priceTolerance: value, expectedRevision: config.revision })
  }
  return { e2e, fixture, call, bill, edit, post, match, tolerance }
}

const change = (values: Row) => [{ id: 'bill-1:po-1:line', ...values }]
const apply = (r: Awaited<ReturnType<typeof boot>>, changes: Row[], expectedRevision = 0) =>
  r.call('purchase.applyBillLineGrid', { id: 'bill-1', expectedRevision, changes })
const get = (r: Awaited<ReturnType<typeof boot>>) =>
  r.call<Row & { lines: Row[] }>('account.getMove', { id: 'bill-1' })

test('#1842 edits rebuild goods, tax and payable through one revision; preview is read only', async (t) => {
  const r = await boot(t),
    before = await get(r)
  const changes = change({ quantity: '1.5', priceUnit: '2000000', discount: '10' })
  const preview = await r.call('purchase.previewBillLineGrid', { id: 'bill-1', expectedRevision: 0, changes })
  assert.equal(preview.ok, true)
  assert.equal(preview.amountTotal, '2970000')
  assert.deepEqual(await get(r), before)
  const input = { id: 'bill-1', expectedRevision: 0, changes }
  const result = (
    await r.e2e.client.call<Row>('purchase.applyBillLineGrid', input, { idempotencyKey: 'bill-grid-save' })
  ).value
  const replay = (
    await r.e2e.client.call<Row>('purchase.applyBillLineGrid', input, { idempotencyKey: 'bill-grid-save' })
  ).value
  assert.deepEqual(replay, result)
  assert.equal(result.ok, true)
  assert.equal(result.revision, 1)
  const after = await get(r)
  assert.equal(after.revision, 1)
  assert.equal(after.amountUntaxed, '2700000')
  assert.equal(after.amountTax, '270000')
  assert.equal(after.amountTotal, '2970000')
  assert.equal(after.lines.length, 3)
  const item = after.lines.find((l) => l.productId)!
  assert.equal(item.quantity, '1.5')
  assert.equal(item.priceUnit, '2000000')
  assert.equal(item.discount, '10')
  assert.equal(item.purchaseLineId, 'po-1:line')
  assert.equal(after.lines.find((l) => l.id === 'bill-1:counterpart')!.credit, '2970000')
  assert.equal(after.lines.find((l) => l.id === 'bill-1:po-1:line:tax:vat10')!.debit, '270000')
  assert.equal((await apply(r, change({ priceUnit: '999' }))).ok, false)
  assert.deepEqual(await get(r), after)
})
test('#1842 over-received quantity and price mismatch use #1864 matching and block posting', async (t) => {
  const r = await boot(t)
  await r.tolerance('2')
  const changes = change({ quantity: '3', priceUnit: '1800000' })
  const preview = await r.call('purchase.previewBillLineGrid', { id: 'bill-1', expectedRevision: 0, changes })
  const lines = (preview.match as Row).lines as Row[]
  assert.equal(lines[0]!.quantityIssue, true)
  assert.equal(lines[0]!.priceIssue, true)
  assert.equal((await apply(r, changes)).ok, true)
  const refused = await r.post('bill-1')
  assert.equal(refused.ok, false)
  assert.match(JSON.stringify(refused), /po-1:line|Bàn làm việc/)
  assert.equal((await get(r)).state, 'draft')
})
test('#1842 validates the entire batch and refuses foreign lines, injected fields, decimals and stale revisions', async (t) => {
  const r = await boot(t),
    before = await get(r)
  for (const changes of [
    [...change({ priceUnit: '20' }), { id: 'other-bill:line', quantity: '1' }],
    change({ accountId: 'payable' }),
    change({ quantity: '-1' }),
    change({ priceUnit: '' }),
    change({ discount: '101' }),
    [...change({ priceUnit: '20' }), ...change({ quantity: '1' })],
  ]) {
    assert.equal((await apply(r, changes)).ok, false)
    assert.deepEqual(await get(r), before)
  }
  const results = await Promise.all([
    apply(r, change({ priceUnit: '1600000' })),
    apply(r, change({ priceUnit: '1700000' })),
  ])
  assert.equal(results.filter((x) => x.ok).length, 1)
  assert.equal((await get(r)).revision, 1)
})
test('#1842 posted bills cannot be edited, and an accountant without configure cannot call the grid', async (t) => {
  const r = await boot(t)
  assert.equal((await r.post('bill-1')).ok, true)
  const before = await get(r)
  assert.equal((await apply(r, change({ quantity: '1' }), Number(before.revision))).ok, false)
  assert.deepEqual(await get(r), before)
  await r.fixture('user.createUser', {
    id: 'viewer1842',
    login: 'viewer1842',
    password: 'test-password',
    name: 'Viewer',
    defaultCompanyId: 'acme',
  })
  await r.fixture('user.grantCompany', { id: 'viewer1842:acme', userId: 'viewer1842', companyId: 'acme' })
  const client = r.e2e.client.anonymous()
  await client.login({ login: 'viewer1842', password: 'test-password' })
  await assert.rejects(
    () =>
      client.call('purchase.applyBillLineGrid', {
        id: 'bill-1',
        expectedRevision: 0,
        changes: change({ quantity: '1' }),
      }),
    { status: 403 },
  )
})
test('#1842 owns a native grid modal and preserves custom journal lines by refusing unsupported structure', async (t) => {
  const r = await boot(t)
  const response = await r.e2e.client.get('/admin/purchase/bill-lines/bill-1/context')
  assert.equal(response.status, 200)
  const body = (await response.json()) as { data: { record: Row; match: Row } }
  assert.equal(body.data.record.id, 'bill-1')
  assert.equal(body.data.match.status, 'ok')
  const page = await r.e2e.client.get('/admin/accounting/vendor-bills/bill-1')
  assert.match(await page.text(), /purchase.billLines/)
  await r.call('account.addMoveLine', {
    id: 'custom-line',
    moveId: 'bill-1',
    name: 'Extra',
    accountId: 'expense',
    debit: '1',
    credit: '0',
  })
  const before = await get(r)
  assert.equal((await apply(r, change({ priceUnit: '20' }), Number(before.revision))).ok, false)
  assert.deepEqual(await get(r), before)
})

for (const mode of ['included', 'excluded'] as const) {
  for (const changeBeforeBill of [true, false]) {
    test(`#1842 creation and grid retain ${mode} source pricing after company policy changes ${changeBeforeBill ? 'before' : 'after'} bill creation`, async (t) => {
      const r = await boot(t, '2', mode, changeBeforeBill)
      const before = await get(r)
      assert.equal(before.taxPriceMode, mode)
      assert.equal(before.amountTotal, mode === 'included' ? '2850000' : '3135000')
      if (!changeBeforeBill) {
        assert.equal(
          (
            await r.call('account.saveDefaults', {
              taxPriceMode: mode === 'included' ? 'excluded' : 'included',
            })
          ).ok,
          true,
        )
        assert.deepEqual(await get(r), before)
      }
      const changes = change({ quantity: '2', priceUnit: '1100000', discount: '0' })
      const preview = await r.call('purchase.previewBillLineGrid', {
        id: 'bill-1',
        expectedRevision: 0,
        changes,
      })
      assert.equal(preview.ok, true)
      assert.equal(preview.amountTotal, mode === 'included' ? '2200000' : '2420000')
      assert.equal((await apply(r, changes)).ok, true)
      const after = await get(r)
      assert.equal(after.taxPriceMode, mode)
      assert.equal(after.amountUntaxed, mode === 'included' ? '2000000' : '2200000')
      assert.equal(after.amountTax, mode === 'included' ? '200000' : '220000')
      assert.equal(after.amountTotal, preview.amountTotal)
    })
  }
}
