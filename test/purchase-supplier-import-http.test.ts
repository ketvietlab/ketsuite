import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Row } from '@ketvietlab/ketjs'
import { boot } from './fixtures/sale/commerce.ts'
const header = 'vendor,product,minQty,price,lead,validFrom,validTo,vendorCode,id'
const sheet = (...rows: string[]) => [header, ...rows].join('\n')
async function seed(t: Parameters<typeof boot>[0]) {
  const r = await boot(t)
  await r.save('partner.savePartner', {
    id: 'vendor-import',
    kind: 'company',
    name: 'Import Vendor',
    ref: 'VENDOR',
  })
  await r.save('product.saveTemplate', {
    id: 'import-product',
    name: 'Import Product',
    type: 'goods',
    uomId: 'each',
    defaultCode: 'IMPORT-SKU',
    purchaseOk: true,
  })
  return r
}
async function preview(r: Awaited<ReturnType<typeof boot>>, data: string) {
  return r.save('purchase.previewSupplierImport', { data })
}
test('supplier import previews without writes, commits exact dates and prices, replays once', async (t) => {
  const r = await seed(t),
    data = sheet('VENDOR,IMPORT-SKU,2,123.4500,5,2026-11-01,2026-11-30,V-001,')
  const before = await r.call('purchase.listSupplierInfo', {})
  const plan = await preview(r, data)
  assert.equal(plan.valid, true)
  assert.deepEqual(await r.call('purchase.listSupplierInfo', {}), before)
  const result = await r.save('purchase.importSupplierInfo', { data, expectedRevision: plan.revision })
  assert.equal(result.createdCount, 1)
  const rows = (await r.call('purchase.listSupplierInfo', {})) as unknown as Row[]
  const saved = rows.find((row) => row.productCode === 'V-001')!
  assert.equal(Number(saved.price), 123.45)
  assert.equal(saved.validFrom, '2026-11-01')
  assert.equal(saved.validUntil, '2026-11-30')
  assert.equal(
    (await r.save('purchase.importSupplierInfo', { data, expectedRevision: plan.revision })).replay,
    true,
  )
  assert.deepEqual(await r.call('purchase.listSupplierInfo', {}), rows)
})
test('supplier import reapplies the same file after a manual price change but replays the same revision', async (t) => {
  const r = await seed(t)
  const values = {
    id: 'reimport-price',
    productUomId: 'each',
    partnerId: 'vendor-import',
    productTemplateId: 'import-product',
    price: '10',
  }
  await r.save('purchase.saveSupplierInfo', values)
  const data = sheet('VENDOR,IMPORT-SKU,1,99,0,,,,reimport-price')
  const first = await preview(r, data)
  const imported = await r.save('purchase.importSupplierInfo', { data, expectedRevision: first.revision })
  assert.equal(imported.replay, false)
  await r.save('purchase.saveSupplierInfo', { ...values, price: '25' })
  const second = await preview(r, data)
  assert.notEqual(second.revision, first.revision)
  const reapplied = await r.save('purchase.importSupplierInfo', { data, expectedRevision: second.revision })
  assert.equal(reapplied.replay, false)
  assert.notEqual(reapplied.id, imported.id)
  const rows = (await r.call('purchase.listSupplierInfo', {})) as unknown as Row[]
  assert.equal(Number(rows.find((row) => row.id === values.id)!.price), 99)
  assert.equal(
    (await r.save('purchase.importSupplierInfo', { data, expectedRevision: second.revision })).replay,
    true,
  )
  assert.deepEqual(await r.call('purchase.listSupplierInfo', {}), rows)
})
test('supplier import refuses the entire batch at the bad row and refuses stale previews', async (t) => {
  const r = await seed(t),
    good = 'VENDOR,IMPORT-SKU,1,200,0,,,,',
    data = sheet(good, 'UNKNOWN,IMPORT-SKU,1,300,0,,,,')
  const before = await r.call('purchase.listSupplierInfo', {})
  const plan = await preview(r, data)
  assert.equal(plan.valid, false)
  assert.equal((plan.errors as Row[])[0]!.row, 3)
  assert.equal(
    (await r.call('purchase.importSupplierInfo', { data, expectedRevision: plan.revision })).ok,
    false,
  )
  assert.deepEqual(await r.call('purchase.listSupplierInfo', {}), before)
  const valid = await preview(r, sheet(good))
  await r.save('product.saveTemplate', {
    expectedRevisionId: (await r.call('product.getTemplate', { id: 'import-product' })).revisionId,
    id: 'import-product',
    name: 'Changed',
    type: 'goods',
    uomId: 'each',
    purchaseOk: true,
  })
  assert.equal(
    (await r.call('purchase.importSupplierInfo', { data: sheet(good), expectedRevision: valid.revision })).ok,
    false,
  )
  assert.deepEqual(await r.call('purchase.listSupplierInfo', {}), before)
})
test('supplier import updates only explicit owned IDs and preserves discount/unit', async (t) => {
  const r = await seed(t)
  await r.save('purchase.saveSupplierInfo', {
    id: 'existing-import',
    partnerId: 'vendor-import',
    productTemplateId: 'import-product',
    productUomId: 'each',
    price: '10',
    discount: '12',
    minQty: '0',
  })
  const data = sheet('VENDOR,IMPORT-SKU,3,99,7,,,,existing-import'),
    plan = await preview(r, data)
  assert.equal(plan.valid, true)
  assert.equal(
    (await r.save('purchase.importSupplierInfo', { data, expectedRevision: plan.revision })).updatedCount,
    1,
  )
  const rows = (await r.call('purchase.listSupplierInfo', {})) as unknown as Row[]
  assert.equal(Number(rows.find((row) => row.id === 'existing-import')!.discount), 12)
  const invalid = await preview(r, sheet('VENDOR,IMPORT-SKU,1,99,0,,,,missing'))
  assert.equal(invalid.valid, false)
})
test('supplier import accepts 500 rows atomically across products, refuses 501 and template overflow', async (t) => {
  const r = await seed(t),
    rows: string[] = []
  for (let i = 0; i < 25; i++) {
    await r.save('product.saveTemplate', {
      id: `bulk-${i}`,
      name: `Bulk ${i}`,
      type: 'goods',
      uomId: 'each',
      defaultCode: `BULK-${i}`,
      purchaseOk: true,
    })
    for (let j = 0; j < 20; j++) rows.push(`VENDOR,BULK-${i},${j},100,0,,,,`)
  }
  const data = sheet(...rows),
    plan = await preview(r, data)
  assert.equal(plan.valid, true, JSON.stringify(plan.errors))
  assert.equal(
    (await r.save('purchase.importSupplierInfo', { data, expectedRevision: plan.revision })).createdCount,
    500,
  )
  assert.equal((await r.call('purchase.previewSupplierImport', { data: sheet(...rows, rows[0]!) })).ok, false)
  const overflow = await preview(r, sheet('VENDOR,BULK-0,25,100,0,,,new,'))
  assert.equal(overflow.valid, false)
})
test('supplier import rejects formulas, ambiguous codes, invalid dates and foreign-company IDs', async (t) => {
  const r = await seed(t)
  const plan = await preview(
    r,
    sheet('VENDOR,IMPORT-SKU,1,=1+1,0,2026-02-30,,,', 'VENDOR,IMPORT-SKU,1,20,0,,,,foreign'),
  )
  assert.equal(plan.valid, false)
  assert.ok((plan.errors as Row[]).some((row) => row.code === 'purchase.import.date'))
  assert.ok((plan.errors as Row[]).some((row) => row.code === 'purchase.import.formula'))
  await r.save('partner.savePartner', { id: 'ambiguous', kind: 'company', name: 'Second', ref: 'VENDOR' })
  const ambiguous = await preview(r, sheet('VENDOR,IMPORT-SKU,1,20,0,,,,'))
  assert.equal(ambiguous.valid, false)
})
test('supplier import requires configure permission and binds preview to its exact rows', async (t) => {
  const r = await seed(t),
    data = sheet('VENDOR,IMPORT-SKU,1,200,0,,,,')
  const plan = await preview(r, data)
  assert.equal(
    (
      await r.call('purchase.importSupplierInfo', {
        data: sheet('VENDOR,IMPORT-SKU,1,999,0,,,,'),
        expectedRevision: plan.revision,
      })
    ).ok,
    false,
  )
  await r.app.fixture.call('user.syncRoleTemplates', {}, { actor: 'system:role-templates' })
  await r.fixture('user.createUser', {
    id: 'import-reader',
    login: 'import-reader',
    password: 'test-password',
    name: 'Reader',
    defaultCompanyId: 'acme',
  })
  await r.fixture('user.grantCompany', { id: 'reader-company', userId: 'import-reader', companyId: 'acme' })
  await r.fixture('user.assignRole', {
    id: 'reader-role',
    userId: 'import-reader',
    roleId: 'commerce.warehouse-operator',
  })
  const client = r.app.client.anonymous()
  await client.login({ login: 'import-reader', password: 'test-password' })
  await assert.rejects(() => client.call('purchase.previewSupplierImport', { data }), { status: 403 })
  await assert.rejects(
    () => client.call('purchase.importSupplierInfo', { data, expectedRevision: plan.revision }),
    { status: 403 },
  )
})
test('a late writer refusal rolls back earlier writes and the receipt', async (t) => {
  const r = await seed(t)
  await r.save('uom.saveUnit', { id: 'weight-import', name: 'Weight', relativeFactor: '1' })
  await r.save('purchase.saveSupplierInfo', {
    id: 'legacy-import',
    partnerId: 'vendor-import',
    productTemplateId: 'import-product',
    productUomId: 'each',
    price: '10',
  })
  // Legacy data with an incompatible unit: only the shared writer knows whether a unit converts.
  await r.app.adapter!.exec(
    `UPDATE purchase_supplier_info SET "productUomId" = 'weight-import' WHERE id = 'legacy-import'`,
  )
  const before = await r.app.adapter!.all('SELECT * FROM purchase_supplier_info')
  const data = sheet('VENDOR,IMPORT-SKU,1,20,0,,,new,', 'VENDOR,IMPORT-SKU,1,30,0,,,,legacy-import'),
    plan = await preview(r, data)
  const result = await r.call('purchase.importSupplierInfo', { data, expectedRevision: plan.revision })
  assert.equal(result.ok, false)
  assert.equal((result.errors as Row[])[0]!.row, 3)
  assert.deepEqual(await r.app.adapter!.all('SELECT * FROM purchase_supplier_info'), before)
  assert.equal((await r.app.adapter!.all('SELECT * FROM purchase_supplier_import')).length, 0)
})
test('supplier import gives a new price the default priority of a hand-made one and keeps an updated one', async (t) => {
  const r = await seed(t)
  // By hand: the list form's priority defaults to 1; this buyer moved one price to 2.
  await r.save('purchase.saveSupplierInfo', {
    id: 'by-hand-default',
    partnerId: 'vendor-import',
    productTemplateId: 'import-product',
    productUomId: 'each',
    price: '30',
  })
  await r.save('purchase.saveSupplierInfo', {
    id: 'by-hand-second',
    partnerId: 'vendor-import',
    productTemplateId: 'import-product',
    productUomId: 'each',
    price: '20',
    sequence: 2,
  })
  const data = sheet('VENDOR,IMPORT-SKU,1,10,0,,,NEW-ROW,', 'VENDOR,IMPORT-SKU,1,25,0,,,,by-hand-second'),
    plan = await preview(r, data)
  assert.equal(plan.valid, true)
  await r.save('purchase.importSupplierInfo', { data, expectedRevision: plan.revision })
  const rows = (await r.call('purchase.listSupplierInfo', {})) as unknown as Row[]
  const priority = (find: (row: Row) => boolean) => rows.find(find)?.sequence
  assert.equal(
    priority((row) => row.id === 'by-hand-default'),
    1,
  )
  assert.equal(
    priority((row) => row.productCode === 'NEW-ROW'),
    1,
    'a new imported price ties a default hand-made one',
  )
  assert.equal(
    priority((row) => row.id === 'by-hand-second'),
    2,
    'an update keeps the priority set by hand',
  )
})
