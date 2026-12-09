import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Row } from '@ketvietlab/ketjs'
import { boot } from './fixtures/sale/commerce.ts'

/**
 * M11 (owner 04-12-2026), a product's BOM from its orders:
 * - A draft says what it will be made of: what the BOM asks for its quantity, or what was typed for it
 *   and saved with the draft.
 * - Confirming an order of a product without a BOM in use keeps its materials as the product's BOM:
 *   in use at once, flexible, for the order's quantity. An order confirmed with none makes no BOM.
 * - A later order takes its materials as changed; the BOM in use is rewritten from them only when who
 *   confirms ticks it and may edit BOMs, under every policy.
 */

const password = 'correct horse'

const ids = (rows: Row[]) =>
  Object.fromEntries(
    rows.map((line) => [String(line.productId).replace(':default', ''), String(line.quantity)]),
  )

const factory = async (t: Parameters<typeof boot>[0]) => {
  const r = await boot(t)
  await r.save('stock.saveWarehouse', { id: 'hcm', name: 'HCM', code: 'HCM' })
  await r.save('stock.saveLocation', { id: 'production', name: 'Sản xuất', usage: 'production' })
  for (const [id, name] of [
    ['apple', 'Táo'],
    ['kiwi', 'Kiwi'],
    ['pear', 'Lê'],
    ['cake', 'Bánh'],
    ['jam', 'Mứt'],
  ] as const) {
    await r.save('product.saveRecord', {
      id,
      name,
      type: 'goods',
      defaultCode: id.toUpperCase(),
      uomId: 'each',
      listPrice: '100',
      saleOk: true,
    })
    await r.save('stock.configureProduct', { templateId: id, isStorable: true, tracking: 'none' })
  }
  await r.save('product.saveRecord', {
    id: 'labour',
    name: 'Nhân công',
    type: 'service',
    defaultCode: 'LABOUR',
    uomId: 'each',
    listPrice: '100',
  })
  // The cake is made to order without a BOM; the jam's BOM, for 3, blocks, with 10% loss on its apples.
  await r.save('manufacturing.saveMakeToOrder', { added: ['cake:default'] })
  await r.save('manufacturing.saveBom', {
    id: 'jam',
    code: 'JAM',
    productId: 'jam:default',
    productQty: '3',
    productUomId: 'each',
    consumption: 'strict',
    lines: [
      {
        id: 'jam-apple',
        productId: 'apple:default',
        productQty: '2',
        productUomId: 'each',
        lossPercent: '10',
      },
      { id: 'jam-kiwi', productId: 'kiwi:default', productQty: '1', productUomId: 'each' },
    ],
  })
  const draft = async (id: string, productId: string, productQty: string, extra: Row = {}) =>
    r.app.client.call<Row>('manufacturing.saveProduction', {
      id,
      name: `HCM/SX/${id}`,
      productId,
      productQty,
      productUomId: 'each',
      sourceLocationId: 'hcm:stock',
      productionLocationId: 'production',
      destinationLocationId: 'hcm:stock',
      scheduledStart: '2026-12-04T01:00:00.000Z',
      ...extra,
    })
  const order = async (id: string) =>
    (await r.app.client.call<Row>('manufacturing.getProduction', { id })).value
  const confirm = async (id: string, extra: Row = {}) =>
    (
      await r.app.client.call<Row>('manufacturing.confirmProduction', {
        id,
        version: (await order(id)).version,
        ...extra,
      })
    ).value
  const needs = async (id: string) =>
    Object.fromEntries(
      ((await r.fixture('manufacturing.getConsumption', { id })).components as Row[]).map((line) => [
        String(line.productId).replace(':default', ''),
        String(line.need),
      ]),
    )
  const bomOf = async (productId: string) =>
    ((await r.call('manufacturing.listBoms', {})) as unknown as Row[]).filter(
      (row) => row.productId === productId && row.active !== false,
    )
  const codes = (result: Row) => ((result.errors as Row[] | undefined) ?? []).map((error) => error.code)
  const page = async (id: string) =>
    (await r.app.client.get(`/admin/manufacturing/orders/${encodeURIComponent(id)}?lang=vi`)).text()
  const post = (id: string, fields: Record<string, string>) =>
    r.app.client.post(
      `/admin/manufacturing/orders/${encodeURIComponent(id)}?lang=vi`,
      new URLSearchParams(fields),
      {
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        redirect: 'manual',
      },
    )
  return { ...r, draft, order, confirm, needs, bomOf, codes, page, post }
}

test('manufacturing BOM from order: a product without a BOM keeps the materials its first order was confirmed with', async (t) => {
  const r = await factory(t)
  assert.equal((await r.draft('c1', 'cake:default', '2', { bomId: null })).value.ok, true)
  const fresh = await r.order('c1')
  assert.deepEqual([fresh.plan, fresh.planSaved], [[], false], 'nothing to follow yet')
  // The materials are checked: goods in use, not the cake itself, once each, above zero.
  const refused = (
    await r.draft('c1', 'cake:default', '2', {
      bomId: null,
      version: fresh.version,
      plan: [
        { productId: 'cake:default', quantity: '1' },
        { productId: 'apple:default', quantity: '6' },
        { productId: 'apple:default', quantity: '1' },
        { productId: 'kiwi:default', quantity: '0' },
        { productId: 'labour:default', quantity: '1' },
      ],
    })
  ).value
  assert.deepEqual(
    ((refused.errors as Row[]) ?? []).map((error) => [error.code, (error.params as Row).line]),
    [
      ['manufacturing.error.planProduct', 1],
      ['manufacturing.error.planProduct', 3],
      ['manufacturing.error.planQty', 4],
      ['manufacturing.error.planProduct', 5],
    ],
  )
  assert.deepEqual((await r.order('c1')).plan, [], 'a refusal keeps nothing')
  const saved = await r.draft('c1', 'cake:default', '2', {
    bomId: null,
    version: fresh.version,
    plan: [
      { productId: 'apple:default', quantity: '6' },
      { productId: 'kiwi:default', quantity: '1' },
    ],
  })
  assert.equal(saved.value.ok, true, JSON.stringify(saved.value))
  const typed = await r.order('c1')
  assert.equal(typed.planSaved, true)
  assert.deepEqual(ids(typed.plan as Row[]), { apple: '6', kiwi: '1' })
  // Saving the draft again without materials keeps what was typed.
  await r.draft('c1', 'cake:default', '3', { bomId: null, version: typed.version })
  assert.deepEqual(ids((await r.order('c1')).plan as Row[]), { apple: '6', kiwi: '1' })
  await r.draft('c1', 'cake:default', '2', { bomId: null, version: (await r.order('c1')).version })

  assert.deepEqual(await r.bomOf('cake:default'), [])
  const confirmed = await r.confirm('c1')
  assert.equal(confirmed.ok, true, JSON.stringify(confirmed))
  const boms = await r.bomOf('cake:default')
  assert.equal(boms.length, 1)
  const bom = await r.call('manufacturing.getBom', { id: boms[0]!.id })
  assert.deepEqual(
    [bom.state, bom.version, bom.consumption, bom.productQty, bom.toOrder, bom.familyId],
    ['active', 1, 'flexible', '2', true, bom.id],
  )
  assert.deepEqual(
    (bom.lines as Row[]).map((line) => [line.productId, line.productQty, line.lossPercent ?? null]),
    [
      ['apple:default', '6', null],
      ['kiwi:default', '1', null],
    ],
  )
  const made = await r.order('c1')
  assert.equal(made.bomId, bom.id, 'the order is made from the BOM it saved')
  assert.equal(made.plan, undefined, 'a confirmed order has no draft materials')
  assert.deepEqual(await r.needs('c1'), { apple: '6', kiwi: '1' })

  // The next order of the cake starts from that BOM, for its own quantity.
  await r.draft('c2', 'cake:default', '4')
  const next = await r.order('c2')
  assert.deepEqual([next.bomId, next.planSaved], [bom.id, false])
  assert.deepEqual(ids(next.plan as Row[]), { apple: '12', kiwi: '2' })

  // Materials typed for one product are not another's: made of jam instead, the draft follows its BOM.
  await r.draft('c3', 'cake:default', '3', { plan: [{ productId: 'pear:default', quantity: '1' }] })
  await r.draft('c3', 'jam:default', '3', { version: (await r.order('c3')).version })
  const other = await r.order('c3')
  assert.deepEqual([other.bomId, other.planSaved], ['jam', false])
  assert.deepEqual(ids(other.plan as Row[]), { apple: '2.2', kiwi: '1' })
  // An order of jam asked without its BOM does not give jam a second BOM.
  await r.draft('c4', 'jam:default', '1', {
    bomId: null,
    plan: [{ productId: 'pear:default', quantity: '1' }],
  })
  assert.equal((await r.confirm('c4')).ok, true)
  assert.deepEqual([(await r.order('c4')).bomId, (await r.bomOf('jam:default')).length], [null, 1])
  assert.deepEqual(await r.needs('c4'), { pear: '1' })
})

test('manufacturing BOM from order: an order confirmed with no materials makes no BOM and keeps its lines open (M11)', async (t) => {
  const r = await factory(t)
  await r.draft('c1', 'cake:default', '1', { bomId: null })
  const confirmed = await r.confirm('c1')
  assert.equal(confirmed.ok, true, JSON.stringify(confirmed))
  assert.deepEqual(await r.bomOf('cake:default'), [])
  assert.equal((await r.order('c1')).bomId, null)
  assert.deepEqual(await r.needs('c1'), {})
})

test('manufacturing BOM from order: a later order changes its own lines, and the BOM in use only when asked, under any policy', async (t) => {
  const r = await factory(t)
  const before = await r.call('manufacturing.getBom', { id: 'jam' })
  // 6 jars of a BOM for 3: apples 2 × 1.1 × 2 = 4.4, kiwi 2.
  await r.draft('j1', 'jam:default', '6')
  assert.deepEqual(ids((await r.order('j1')).plan as Row[]), { apple: '4.4', kiwi: '2' })
  const plan = [
    { productId: 'apple:default', quantity: '6.6' },
    { productId: 'kiwi:default', quantity: '2' },
    { productId: 'pear:default', quantity: '4' },
  ]
  // Not asked: the order takes the lines, the BOM stays.
  const kept = await r.confirm('j1', { plan })
  assert.equal(kept.ok, true, JSON.stringify(kept))
  assert.deepEqual(await r.needs('j1'), { apple: '6.6', kiwi: '2', pear: '4' })
  assert.deepEqual(await r.call('manufacturing.getBom', { id: 'jam' }), before)

  // Asked: the BOM in use takes them, brought back to its own quantity before loss. One jar needs a
  // third of each line: kiwi shows 0.333333, which is left as the BOM asks.
  await r.draft('j2', 'jam:default', '1')
  assert.deepEqual(ids((await r.order('j2')).plan as Row[]), { apple: '0.733333', kiwi: '0.333333' })
  const rewritten = await r.confirm('j2', {
    plan: [
      { productId: 'apple:default', quantity: '1.1' },
      { productId: 'kiwi:default', quantity: '0.333333' },
      { productId: 'pear:default', quantity: '1' },
    ],
    updateBom: true,
  })
  assert.equal(rewritten.ok, true, JSON.stringify(rewritten))
  assert.deepEqual(await r.needs('j2'), { apple: '1.1', kiwi: '0.333333', pear: '1' })
  const after = await r.call('manufacturing.getBom', { id: 'jam' })
  assert.deepEqual(
    [after.state, after.consumption, after.code, after.productQty],
    [before.state, 'strict', 'JAM', before.productQty],
  )
  assert.deepEqual(
    (after.lines as Row[]).map((line) => [
      line.id,
      line.productId,
      line.productQty,
      line.lossPercent ?? null,
    ]),
    [
      // 1.1 for 1 is 3.3 for 3, before 10% loss: 3.
      ['jam-apple', 'apple:default', '3', '10'],
      // Left as the BOM asks: kept as it was, not 0.999999.
      ['jam-kiwi', 'kiwi:default', '1', null],
      [(after.lines as Row[])[2]!.id, 'pear:default', '3', null],
    ],
  )
  // A draft whose materials were saved is confirmed with them, and lets them go.
  await r.draft('j3', 'jam:default', '2', { plan: [{ productId: 'pear:default', quantity: '1' }] })
  assert.equal((await r.confirm('j3')).ok, true)
  assert.deepEqual(await r.needs('j3'), { pear: '1' })
})

test('manufacturing BOM from order HTTP: the draft page saves and confirms its materials, and only a BOM editor may rewrite the BOM', async (t) => {
  const r = await factory(t)
  await r.draft('j1', 'jam:default', '2')
  const draftPage = await r.page('j1')
  assert.match(draftPage, /name="action" value="plan"[^>]*form="manufacturing-order-plan"/)
  assert.match(draftPage, /name="action" value="confirm"/)
  assert.match(draftPage, /name="updateBom"/)
  assert.match(draftPage, /Cập nhật định mức theo lệnh này/)
  assert.match(draftPage, /data-ui="description-list" aria-label="Làm gì" data-columns="3"/)
  // Kiwi dropped, pear added, apples changed: saved with the draft.
  const saved = await r.post('j1', {
    planForm: '1',
    action: 'plan',
    plan: JSON.stringify({
      added: [{ id: 'new-1', index: 2, values: { productId: 'pear:default', quantity: 3 } }],
      updated: [{ id: 'jam-apple', values: { quantity: 5 } }],
      removed: ['jam-kiwi'],
      order: null,
    }),
  })
  assert.equal(saved.status, 303, await saved.text())
  const typed = await r.order('j1')
  assert.equal(typed.planSaved, true)
  assert.deepEqual(ids(typed.plan as Row[]), { apple: '5', pear: '3' })
  // A refused row is said in words, its grid kept.
  const refused = await r.post('j1', {
    planForm: '1',
    action: 'plan',
    plan: JSON.stringify({
      added: [],
      updated: [{ id: `${String(typed.id)}:plan:2`, values: { quantity: 0 } }],
      removed: [],
      order: null,
    }),
  })
  assert.equal(refused.status, 200)
  const refusedPage = await refused.text()
  assert.match(refusedPage, /Dòng 2: số lượng cần phải lớn hơn 0\./)
  assert.match(refusedPage, /carry(?:&quot;|"):/)

  // Confirmed from the page with its grid changed and the rewrite ticked: both take the change.
  await r.draft('j2', 'jam:default', '3')
  const asked = await r.post('j2', {
    planForm: '1',
    action: 'confirm',
    updateBom: 'on',
    plan: JSON.stringify({
      added: [],
      updated: [{ id: 'jam-kiwi', values: { quantity: 2 } }],
      removed: [],
      order: null,
    }),
  })
  assert.equal(asked.status, 303, await asked.text())
  assert.deepEqual(await r.needs('j2'), { apple: '2.2', kiwi: '2' })
  assert.deepEqual(
    ((await r.call('manufacturing.getBom', { id: 'jam' })).lines as Row[]).map((line) => [
      line.productId,
      line.productQty,
    ]),
    [
      ['apple:default', '2'],
      ['kiwi:default', '2'],
    ],
  )

  // A planner who may confirm but not edit BOMs is not offered the rewrite, and is refused it.
  await r.fixture('user.saveRole', { id: 'planner', name: 'planner' })
  await r.save('user.setRoleBundles', {
    roleId: 'planner',
    bundleKeys: [
      'manufacturing.approve',
      'manufacturing.operate',
      'manufacturing.view',
      'manufacturing_backend.view',
      'product.view',
      'uom.view',
    ],
    reason: 'M11 BOM from order',
    expectedAuthorizationRevision: ((await r.call('user.authorizationState', {})) as Row).revision,
    idempotencyKey: 'planner-bundles',
  })
  await r.fixture('user.createUser', {
    id: 'ha',
    login: 'ha',
    password,
    name: 'Hà',
    defaultCompanyId: 'acme',
  })
  await r.fixture('user.grantCompany', { id: 'ha:acme', userId: 'ha', companyId: 'acme' })
  await r.fixture('user.assignRole', { id: 'ha:role', userId: 'ha', roleId: 'planner' })
  await r.app.client.logout()
  await r.app.client.login({ login: 'ha', password })
  assert.doesNotMatch(await r.page('j1'), /name="updateBom"/)
  const denied = await r.confirm('j1', { updateBom: true })
  assert.deepEqual(r.codes(denied), ['manufacturing.error.bomEditDenied'])
  assert.equal((await r.order('j1')).state, 'draft')

  // Confirmed from the page with its saved materials: the order takes them, the BOM stays.
  const before = await r.call('manufacturing.getBom', { id: 'jam' })
  const confirmed = await r.post('j1', { planForm: '1', action: 'confirm' })
  assert.equal(confirmed.status, 303, await confirmed.text())
  assert.deepEqual(await r.needs('j1'), { apple: '5', pear: '3' })
  assert.deepEqual(await r.call('manufacturing.getBom', { id: 'jam' }), before)
  // Once confirmed, what it makes is read-only with what was made, and the buttons say what they do.
  const running = await r.page('j1')
  assert.match(running, /data-ui="description-list" aria-label="Làm gì" data-columns="3"/)
  // Rendered markup carries hydration markers between the label and its value.
  const fact = (label: string, value: string) =>
    new RegExp(
      `key-value-label">(?:<!--[^>]*-->)*${label}(?:<!--[^>]*-->)*</dt>(?:<!--[^>]*-->)*<dd data-ui="key-value-value">(?:<!--[^>]*-->)*${value}<`,
    )
  assert.match(running, fact('Thành phẩm', 'Mứt'))
  assert.match(running, fact('Đã làm', '0 Each'))
  assert.doesNotMatch(running, /name="plan"|manufacturing-order-plan/)
  assert.match(running, /Lưu nguyên liệu đã dùng/)
  assert.match(running, /Nhập kho thành phẩm/)
})
