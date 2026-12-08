import { withoutGlobalSearchDialog } from './helpers/shell.ts'
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { Row } from '@ketvietlab/ketjs'
import { createTestDeployment } from '@ketvietlab/ketjs/testing'
import { ketsuite } from '../apps/ketsuite/deployment.ts'

async function bootBoms(t: TestContext) {
  const e2e = await createTestDeployment(ketsuite, { worker: false })
  t.after(() => e2e.close())
  const scope = { company: 'acme', branches: null }
  const fixture = (name: string, input: Record<string, unknown>) => e2e.fixture.call(name, input, { scope })

  await fixture('partner.savePartner', { id: 'acme-party', kind: 'company', name: 'ACME' })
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
  await fixture('uom.saveUnit', { id: 'kg', name: 'kg', relativeFactor: '1' })
  for (const [id, name, code] of [
    ['basket', 'Giỏ trái cây', 'BASKET'],
    ['apple', 'Táo', 'APPLE'],
  ]) {
    await fixture('product.saveTemplate', {
      id: `${id}-template`,
      name,
      type: 'goods',
      uomId: 'kg',
      listPrice: '0',
    })
    await fixture('product.saveVariant', {
      id,
      templateId: `${id}-template`,
      combinationKey: '',
      defaultCode: code,
    })
  }
  await fixture('manufacturing.saveBom', {
    id: 'existing-bom',
    code: 'BOM/0001',
    productId: 'basket',
    productQty: '10',
    productUomId: 'kg',
    lines: [],
    operations: [],
  })
  await e2e.client.login({ login: 'admin', password: 'correct horse' })
  return e2e
}

const FORM = { 'content-type': 'application/x-www-form-urlencoded' }

/** What the BOM page posts to make a BOM: its settings and every grid row, with no unit of its own. */
const createForm = (
  id: string,
  code: string,
  rows: { lines?: Row[]; operations?: Row[]; byproducts?: Row[] } = {},
) =>
  new URLSearchParams({
    id,
    creating: '1',
    code,
    productId: 'basket',
    productQty: '12.5',
    productUomId: '',
    consumption: 'warning',
    lines: JSON.stringify(
      rows.lines ?? [{ id: `${id}:a`, productId: 'apple', productQty: '2', productUomId: 'kg' }],
    ),
    operations: JSON.stringify(rows.operations ?? []),
    byproducts: JSON.stringify(rows.byproducts ?? []),
  })

test('manufacturing BOM HTTP: Create opens the BOM page in create mode, not a one-row modal', async (t) => {
  const e2e = await bootBoms(t)

  const list = await (await e2e.client.get('/admin/manufacturing/boms?lang=vi')).text()
  assert.match(list, /data-ui="list-page"/)
  assert.match(list, /href="\/admin\/manufacturing\/boms\/new\?lang=vi"/)
  assert.doesNotMatch(list, /create=1/)
  assert.doesNotMatch(withoutGlobalSearchDialog(list), /data-ui="record-form"|data-ui="modal-layer"/)
  // The old modal address is just the list now.
  const legacy = await (await e2e.client.get('/admin/manufacturing/boms?create=1&lang=vi')).text()
  assert.doesNotMatch(withoutGlobalSearchDialog(legacy), /data-ui="modal-layer"/)

  const page = await e2e.client.get('/admin/manufacturing/boms/new?lang=vi')
  assert.equal(page.status, 200)
  const html = await page.text()
  assert.match(html, /manufacturing\.bom-page/)
  assert.match(html, /manufacturing-bom-help/)

  const context = await e2e.client.get('/admin/manufacturing/boms/new/context?lang=vi')
  assert.equal(context.status, 200)
  const { data, messages } = (await context.json()) as { data: Row; messages: Record<string, string> }
  const record = data.record as Row
  assert.deepEqual(
    [record.state, record.productQty, record.consumption, record.lines, record.operations, record.byproducts],
    ['draft', '1', 'warning', [], [], []],
  )
  assert.deepEqual(data.can, {
    save: true,
    submit: false,
    approve: false,
    reject: false,
    newVersion: false,
    archive: false,
    products: true,
    // A BOM not made yet has no product page to lead back to.
    productPage: false,
    variantPage: false,
  })
  assert.ok(typeof data.draftId === 'string' && data.draftId)
  // The product picker's labels ride on the page, so it never shows a bare message key.
  assert.ok(messages['backend.relation.choose'])
  // The pickers name products; none is offered by its id.
  const products = (data.choices as Record<string, Row[]>).products!
  assert.ok(products.some((row) => row.id === 'basket' && /Giỏ trái cây/.test(String(row.displayName))))
  assert.ok(products.every((row) => String(row.displayName ?? '') !== String(row.id)))
})

test('manufacturing BOM HTTP: a reader who cannot save has no Create and the create address is a 403', async (t) => {
  const e2e = await bootBoms(t)
  const scope = { company: 'acme', branches: null }
  await e2e.fixture.call(
    'user.createUser',
    { id: 'plain', login: 'plain', password: 'correct horse', name: 'Plain', defaultCompanyId: 'acme' },
    { scope },
  )
  await e2e.fixture.call(
    'user.grantCompany',
    { id: 'plain:acme', userId: 'plain', companyId: 'acme' },
    { scope },
  )
  const plain = e2e.client.anonymous()
  await plain.login({ login: 'plain', password: 'correct horse' })
  assert.equal((await plain.get('/admin/manufacturing/boms/new?lang=vi')).status, 403)
  assert.equal((await plain.get('/admin/manufacturing/boms/new/context?lang=vi')).status, 403)
  const refused = await plain.post(
    '/admin/manufacturing/boms/record-command?lang=vi',
    createForm('x', 'BOM/NO'),
    {
      headers: FORM,
    },
  )
  assert.equal(refused.status, 403)
  assert.equal((await e2e.client.call<Row[]>('manufacturing.listBoms', {})).value.length, 1)
})

test('manufacturing BOM HTTP: the first save makes a draft in the product unit, with every grid, and refusals keep the rows', async (t) => {
  const e2e = await bootBoms(t)
  const scope = { company: 'acme', branches: null }
  await e2e.fixture.call('manufacturing.saveWorkCenter', { id: 'cook', code: 'NAU', name: 'Nấu' }, { scope })
  const post = async (body: URLSearchParams, headers: Record<string, string> = FORM) =>
    (await (
      await e2e.client.post('/admin/manufacturing/boms/record-command?lang=vi', body, { headers })
    ).json()) as { value: { ok: boolean; id?: string; errors?: Array<Row> } }

  const cross = await e2e.client.post(
    '/admin/manufacturing/boms/record-command?lang=vi',
    createForm('c1', 'BOM/X'),
    {
      headers: { ...FORM, origin: 'https://cross-site.example' },
    },
  )
  assert.equal(cross.status, 403)

  // Nothing to make it from is refused beside the lines grid, and nothing is written.
  const empty = await post(createForm('empty', 'BOM/EMPTY', { lines: [] }))
  assert.equal(empty.value.ok, false)
  assert.deepEqual(empty.value.errors, [{ field: 'lines', messageKey: 'manufacturing.error.bomEmpty' }])
  // A row without a quantity or a work center is named by grid and row.
  const refused = await post(
    createForm('refused', 'BOM/BAD', {
      lines: [{ id: 'refused:a', productId: 'apple', productQty: '', productUomId: 'kg' }],
      operations: [{ id: 'refused:o', name: 'Nấu', workCenterId: '', durationExpected: 30 }],
    }),
  )
  assert.equal(refused.value.ok, false)
  assert.deepEqual(
    (refused.value.errors ?? []).map((error) => error.message),
    [
      'Công đoạn, dòng 1: Chưa chọn khu sản xuất cho công đoạn.',
      'Nguyên vật liệu, dòng 1: Số lượng không hợp lệ.',
    ],
  )
  assert.equal((await e2e.client.call<Row[]>('manufacturing.listBoms', {})).value.length, 1)

  const created = await post(
    createForm('made', 'BOM/0002', {
      lines: [
        {
          id: 'made:a',
          productId: 'apple',
          productQty: '2',
          productUomId: 'kg',
          lossPercent: '5',
          operationId: 'made:o1',
        },
        { id: 'made:b', productId: 'apple', productQty: '1', productUomId: 'kg', lossPercent: '0' },
      ],
      operations: [
        { id: 'made:o1', name: 'Nấu', workCenterId: 'cook', durationExpected: 30, timeMode: 'fixed' },
        { id: 'made:o2', name: 'Đóng gói', workCenterId: 'cook', durationExpected: 10, timeMode: 'quantity' },
      ],
      byproducts: [{ id: 'made:p', productId: 'apple', productQty: '1', productUomId: 'kg' }],
    }),
  )
  assert.equal(created.value.ok, true, JSON.stringify(created.value))
  assert.equal(created.value.id, 'made')
  const bom = (await e2e.client.call<Row>('manufacturing.getBom', { id: 'made' })).value
  assert.deepEqual(
    [bom.state, bom.productUomId, bom.consumption, bom.productQty],
    ['draft', 'kg', 'warning', '12.5'],
  )
  assert.deepEqual(
    [(bom.lines as Row[]).length, (bom.operations as Row[]).length, (bom.byproducts as Row[]).length],
    [2, 2, 1],
  )
  assert.deepEqual(
    (bom.lines as Row[]).map((line) => line.lossPercent),
    ['5', '0'],
  )
})

test('manufacturing BOM HTTP: a draft saves both grids in one post, names a refused row, and needs another approver', async (t) => {
  const e2e = await bootBoms(t)
  const scope = { company: 'acme', branches: null }
  await e2e.fixture.call('manufacturing.saveWorkCenter', { id: 'cook', code: 'NAU', name: 'Nấu' }, { scope })
  await e2e.fixture.call(
    'user.createUser',
    {
      id: 'owner',
      login: 'owner',
      password: 'correct horse',
      name: 'Owner',
      defaultCompanyId: 'acme',
      superuser: true,
    },
    { scope },
  )
  await e2e.fixture.call(
    'user.grantCompany',
    { id: 'owner:acme', userId: 'owner', companyId: 'acme' },
    { scope },
  )
  const id = 'btp-02'
  const created = await e2e.client.post(
    '/admin/manufacturing/boms/record-command?lang=vi',
    createForm(id, 'BTP-02'),
    { headers: FORM },
  )
  assert.equal(((await created.json()) as { value: Row }).value.ok, true)
  const page = `/admin/manufacturing/boms/${id}?lang=vi`

  const html = await (await e2e.client.get(page)).text()
  assert.match(html, /manufacturing\.bom-page/)
  assert.match(html, /manufacturing-bom-help/)
  const contextOf = async (client = e2e.client) => {
    const response = await client.get(`/admin/manufacturing/boms/${encodeURIComponent(id)}/context?lang=vi`)
    assert.equal(response.status, 200)
    return ((await response.json()) as { data: Row }).data
  }
  const draft = await contextOf()
  assert.deepEqual([(draft.record as Row).productQty, (draft.record as Row).productUomId], ['12.5', 'kg'])
  assert.deepEqual(draft.can, {
    save: true,
    submit: true,
    approve: false,
    reject: false,
    newVersion: false,
    archive: true,
    products: true,
    productPage: true,
    variantPage: true,
  })
  // The page leads back to the product it makes: the variant carries its template.
  assert.equal(
    ((draft.choices as Record<string, Row[]>).products ?? []).find((row) => row.id === 'basket')?.templateId,
    'basket-template',
  )

  const save = (lines: Row[], operations: Row[]) =>
    e2e.client.post(
      '/admin/manufacturing/boms/record-command?lang=vi',
      new URLSearchParams({
        id,
        code: 'BTP-02',
        productId: 'basket',
        productQty: '10',
        productUomId: 'kg',
        consumption: 'strict',
        lines: JSON.stringify(lines),
        operations: JSON.stringify(operations),
      }),
      { headers: { 'content-type': 'application/x-www-form-urlencoded' } },
    )
  const refused = (await (
    await save(
      [
        { id: `${id}:a`, productId: 'apple', productQty: '1', productUomId: 'kg' },
        { id: `${id}:b`, productId: '', productQty: '1', productUomId: 'kg' },
        { id: `${id}:c`, productId: 'apple', productQty: '1', productUomId: 'kg', lossPercent: '60' },
      ],
      [{ id: `${id}:o`, name: 'Nấu', workCenterId: '', durationExpected: 30 }],
    )
  ).json()) as { value: { ok: boolean; errors: Array<{ field: string; message: string }> } }
  assert.equal(refused.value.ok, false)
  assert.deepEqual(
    refused.value.errors.map((error) => error.message),
    [
      'Công đoạn, dòng 1: Chưa chọn khu sản xuất cho công đoạn.',
      'Nguyên vật liệu, dòng 2: Chưa chọn nguyên liệu.',
      'Nguyên vật liệu, dòng 3: Hao hụt phải từ 0 đến 50%.',
    ],
  )
  // A refused row leaves every row as it was.
  assert.equal(((await contextOf()).record as Row).consumption, 'warning')
  const lines = Array.from({ length: 6 }, (_, index) => ({
    id: `${id}:line-${index}`,
    productId: 'apple',
    productQty: String(index + 1),
    productUomId: 'kg',
    lossPercent: '2',
    operationId: `${id}:op-${index % 3}`,
  }))
  const operations = ['Cân', 'Nấu', 'Đóng gói'].map((name, index) => ({
    id: `${id}:op-${index}`,
    name,
    workCenterId: 'cook',
    durationExpected: 10 * (index + 1),
    timeMode: index === 1 ? 'fixed' : 'quantity',
  }))
  const saved = (await (await save(lines, operations)).json()) as { value: Row }
  assert.equal(saved.value.ok, true, JSON.stringify(saved.value))
  const record = (await contextOf()).record as Row
  assert.deepEqual(
    [(record.lines as Row[]).length, (record.operations as Row[]).length, record.consumption],
    [6, 3, 'strict'],
  )

  assert.equal(
    (await e2e.client.call<Row>('manufacturing.submitBom', { id, reason: 'Công thức mới' })).value.ok,
    true,
  )
  assert.equal(((await contextOf()).can as Row).save, false)
  const self = await e2e.client.call<Row>('manufacturing.approveBom', { id })
  assert.equal((self.value.errors as Row[])[0]?.code, 'manufacturing.error.sameReviewer')
  const owner = e2e.client.anonymous()
  await owner.login({ login: 'owner', password: 'correct horse' })
  assert.equal(((await contextOf(owner)).can as Row).approve, true)
  assert.equal((await owner.call<Row>('manufacturing.approveBom', { id })).value.ok, true)
  const active = await contextOf()
  assert.equal((active.record as Row).state, 'active')
  assert.equal((active.can as Row).newVersion, true)
  // The rail names who sent the version and who approved it.
  assert.deepEqual(
    ((active.choices as Record<string, Row[]>).people ?? []).map((person) => person.name).sort(),
    ['Administrator', 'Owner'],
  )
})
