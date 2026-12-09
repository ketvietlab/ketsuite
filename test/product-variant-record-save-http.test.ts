// T-35: there is no variant dialog; each variant's own fields are typed on its line of the product
// page and written by the page's one save, `product.saveRecord` input `variants`. Over HTTP, as the
// Commerce roles call it: the fields are written in the save's transaction, a refusal writes none
// of the save, and each field group (P28) stays its role's.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTestDeployment } from '@ketvietlab/ketjs/testing'
import type { Row, Scope } from '@ketvietlab/ketjs'
import { commerce } from '../packages/ketsuite/src/deployment.ts'

const PASSWORD = 'variant-record-pass'

test('T-35: the page save writes each variant own fields atomically, group by group', async (t) => {
  const app = await createTestDeployment(commerce, { worker: false })
  t.after(() => app.close())
  const run = async <T = Row>(fn: string, input: Row, actor: string | null, scope?: Scope) =>
    (await app.fixture.call<T>(fn, input, { actor, ...(scope ? { scope } : {}) })).value
  const tenant = await run<{ ok: boolean; companyId: string; branchId: string; userId: string }>(
    'user.provisionAdmin',
    {
      companyName: 'An Việt',
      companyCode: 'AV',
      currency: 'VND',
      adminLogin: 'owner',
      adminName: 'Owner',
      adminPassword: 'correct horse battery',
    },
    'system:provision',
  )
  assert.equal(tenant.ok, true)
  assert.equal((await run('user.syncRoleTemplates', {}, 'system:role-templates')).ok, true)
  const scope: Scope = { company: tenant.companyId, companies: [tenant.companyId], branch: tenant.branchId }
  const admin = async <T = Row>(fn: string, input: Row) => {
    const row = await run<T>(fn, input, tenant.userId, scope)
    assert.equal((row as Row).ok, true, `${fn}: ${JSON.stringify(row)}`)
    return row
  }
  const signedIn = async (userId: string, role: string) => {
    await run('user.createUser', { id: userId, login: userId, name: userId, password: PASSWORD }, null)
    await admin('user.grantCompany', { id: `${userId}:company`, userId, companyId: tenant.companyId })
    await admin('user.assignRole', { id: `${userId}:${role}`, userId, roleId: role })
    const client = app.client.anonymous().with({ followRedirects: true })
    await client.login({ login: userId, password: PASSWORD })
    return async (fn: string, input: Row) => {
      const response = await client.request(`/_ket/fn/${fn}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input),
      })
      const body = (await response.json()) as Row
      return { status: response.status, value: (body.value ?? body) as Row }
    }
  }
  const quanly = await signedIn('quanly', 'commerce.sales-manager')
  const kho = await signedIn('kho', 'commerce.warehouse-manager')
  const ketoan = await signedIn('ketoan', 'commerce.accountant')

  await admin('uom.saveUnit', { id: 'unit', name: 'Chai', relativeFactor: '1' })
  await admin('product.saveTemplate', {
    id: 'tee',
    name: 'Serum',
    type: 'goods',
    uomId: 'unit',
    listPrice: '100',
  })
  await admin('product.saveAttribute', { id: 'size', name: 'Dung tích', createVariant: 'always' })
  for (const id of ['s30', 's50', 's100'])
    await admin('product.saveAttributeValue', { id, attributeId: 'size', name: id })
  await admin('product.saveAttributeLine', {
    id: 'tee:size',
    templateId: 'tee',
    attributeId: 'size',
    valueIds: ['s30', 's50'],
  })
  await admin('product.generateVariants', { templateId: 'tee' })
  const variants = async () =>
    (await app.adapter!.all(
      'SELECT id, "defaultCode", barcode, "hsCode", weight, volume, active, "combinationKey" FROM product_product WHERE "templateId" = ? ORDER BY "combinationKey"',
      ['tee'],
    )) as Row[]
  const byKey = async (key: string) => (await variants()).find((row) => row.combinationKey === key)!
  const v30 = String((await byKey('s30')).id)
  const v50 = String((await byKey('s50')).id)
  const template = async () =>
    (await app.adapter!.all('SELECT name, "revisionId" FROM product_template WHERE id = ?', ['tee']))[0]!
  const cost = async (id: string) =>
    (await app.adapter!.all('SELECT "standardPrice" FROM product_cost WHERE "productId" = ?', [id]))[0]
      ?.standardPrice ?? null
  const save = async (call: typeof kho, input: Row) => {
    const held = await template()
    return call('product.saveRecord', {
      id: 'tee',
      expectedRevisionId: held.revisionId,
      type: 'goods',
      name: held.name,
      ...input,
    })
  }

  // The catalogue's fields of one variant, beside the other's, in the page's one save.
  const otherCode = (await byKey('s50')).defaultCode
  const saved = await save(quanly, {
    variants: [
      { id: v30, defaultCode: 'SR-30X', weight: '0.25', volume: '0.0003' },
      { id: v50, active: false },
    ],
  })
  assert.equal(saved.value.ok, true, JSON.stringify(saved))
  const after = await byKey('s30')
  assert.equal(after.defaultCode, 'SR-30X')
  assert.equal(Number(after.weight), 0.25)
  assert.equal(Number(after.volume), 0.0003)
  assert.equal(Boolean((await byKey('s50')).active), false, 'the other variant stops selling')
  // Left out, a field keeps what is stored: the other variant's code is untouched.
  assert.equal((await byKey('s50')).defaultCode, otherCode)

  // A refused field writes nothing of the save, the name included, and names the variant field.
  const before = await template()
  const refused = await save(quanly, {
    name: 'Serum mới',
    variants: [{ id: v30, defaultCode: 'SR-30Y', weight: 'nặng' }],
  })
  assert.equal(refused.value.ok, false)
  assert.deepEqual(
    (refused.value.errors as Row[]).map((issue) => issue.field),
    [`variants.${v30}.weight`],
  )
  assert.equal((await template()).name, before.name)
  assert.equal((await byKey('s30')).defaultCode, 'SR-30X')

  // Stopping the last selling variant is the setup's own refusal, still atomic.
  const last = await save(quanly, { variants: [{ id: v30, active: false }] })
  assert.equal(last.value.ok, false)
  assert.equal((last.value.errors as Row[])[0]!.code, 'product.error.variant.lastActive')
  assert.equal(Boolean((await byKey('s30')).active), true)

  // The stock manager: barcode and HS code; an invalid HS code is refused under its field.
  assert.equal(
    (await save(kho, { variants: [{ id: v30, barcode: '8930000000026', hsCode: '3304.99' }] })).value.ok,
    true,
  )
  assert.equal((await byKey('s30')).barcode, '8930000000026')
  assert.equal((await byKey('s30')).hsCode, '330499')
  const badHs = await save(kho, { variants: [{ id: v30, hsCode: '12' }] })
  assert.deepEqual(badHs.value.errors, [
    { field: `variants.${v30}.hsCode`, code: 'product.error.variant.hsCode' },
  ])
  // The catalogue's fields and the cost are not the stock manager's: 403, and nothing written.
  const notStock = await save(kho, { variants: [{ id: v30, barcode: '8930000000033', costPrice: '45' }] })
  assert.equal(notStock.status, 403, JSON.stringify(notStock))
  assert.equal(
    (await save(kho, { variants: [{ id: v30, barcode: '8930000000033', defaultCode: 'KHO' }] })).status,
    403,
  )
  assert.equal((await byKey('s30')).barcode, '8930000000026')
  assert.equal(await cost(v30), null)

  // The accountant sets the variant cost through the page save; the catalogue's fields are refused.
  assert.equal((await save(ketoan, { variants: [{ id: v30, costPrice: '45' }] })).value.ok, true)
  assert.equal(Number(await cost(v30)), 45)
  assert.equal((await save(ketoan, { variants: [{ id: v30, weight: '9' }] })).status, 403)
  assert.equal(Number((await byKey('s30')).weight), 0.25)
  // A value equal to the stored one is no change, so it needs no group.
  assert.equal(
    (await save(ketoan, { variants: [{ id: v30, weight: '0.25', costPrice: '45' }] })).value.ok,
    true,
  )

  // Attributes and variant fields in one save: the patch meets the variant the change keeps.
  const lines = await save(quanly, {
    attributeLines: [
      {
        attributeId: 'size',
        values: ['s30', 's50', 's100'].map((valueId) => ({ valueId, priceExtra: '0' })),
      },
    ],
    variants: [{ id: v30, defaultCode: 'SR-30Z' }],
  })
  assert.equal(lines.value.ok, true, JSON.stringify(lines))
  assert.equal((await byKey('s30')).defaultCode, 'SR-30Z')
  assert.ok(await byKey('s100'), 'the new value made its variant')
  // A variant that is not on this product is named, and nothing is written.
  const gone = await save(quanly, { variants: [{ id: 'elsewhere', defaultCode: 'X' }] })
  assert.deepEqual(gone.value.errors, [{ field: 'variants.elsewhere', code: 'product.error.variant.gone' }])
  // A save without `variants` behaves as before.
  assert.equal((await save(quanly, {})).value.ok, true)
})
