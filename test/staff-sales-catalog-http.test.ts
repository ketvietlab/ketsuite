import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { sqliteStore } from '@ketvietlab/ketjs'
import type { Row } from '@ketvietlab/ketjs'
import { postgresAdapter } from '@ketvietlab/ketjs-postgres'
import { createCommerceDeployment } from '../packages/ketsuite/src/deployment.ts'
import { createCommerceTestDeployment } from './commerce-test-deployment.ts'

// The staff chat catalogue (`sales/catalog`): what a seller offers in a conversation,
// with the price, the stock left and a picture, for the session's company only.

type Envelope<T> = { data: T; error: { code: string } | null }
type Page = { items: Row[]; warehouseId: string | null; nextCursor: string | null }

async function boot(t: TestContext) {
  const deployment = createCommerceDeployment(async (config) => {
    if (!config.databaseUrl) return sqliteStore(config)
    const adapter = postgresAdapter(config.databaseUrl)
    await adapter.open()
    return adapter
  })
  const app = await createCommerceTestDeployment(deployment, { worker: false })
  t.after(() => app.close())
  const fixture = async (fn: string, input: Row, company = 'acme') => {
    const result = (await app.fixture.call<Row>(fn, input, { scope: { company, branches: null } })).value
    assert.notEqual((result as Row | null)?.ok, false, `${fn}: ${JSON.stringify(result)}`)
    return result
  }
  for (const id of ['acme', 'other']) {
    await fixture('partner.savePartner', { id: `${id}-party`, kind: 'company', name: id }, id)
    await fixture('company.saveCompany', { id, partnerId: `${id}-party`, currency: 'VND' }, id)
  }
  await fixture('user.createUser', {
    id: 'seller',
    login: 'seller',
    password: 'correct horse battery',
    name: 'Seller',
    defaultCompanyId: 'acme',
    superuser: true,
  })
  // The seller may read both companies; the session acts for one.
  for (const company of ['acme', 'other'])
    await fixture('user.grantCompany', { id: `seller:${company}`, userId: 'seller', companyId: company })

  await fixture('uom.saveUnit', { id: 'kg', name: 'kg', relativeFactor: '1' })
  await fixture('product.saveCategory', { id: 'fruit', name: 'Trái cây' })
  for (const template of [
    { id: 'mango-template', name: 'Xoài Cát', type: 'goods', categoryId: 'fruit', listPrice: '120000' },
    { id: 'bag-template', name: 'Túi giấy', type: 'goods', listPrice: '2000' },
    { id: 'wrap-template', name: 'Gói quà', type: 'service', listPrice: '15000' },
    { id: 'buy-template', name: 'Xoài giống', type: 'goods', listPrice: '1', saleOk: false },
  ])
    await fixture('product.saveTemplate', { uomId: 'kg', saleOk: true, purchaseOk: false, ...template })
  for (const [id, templateId, defaultCode] of [
    ['mango', 'mango-template', 'XCAT-01'],
    ['bag', 'bag-template', 'TUI-01'],
    ['wrap', 'wrap-template', 'GOI-01'],
    ['buy', 'buy-template', 'BUY-01'],
  ])
    await fixture('product.saveVariant', { id, templateId, defaultCode, combinationKey: '' })
  await fixture('stock.configureProduct', {
    templateId: 'mango-template',
    isStorable: true,
    tracking: 'none',
  })
  await fixture('stock.configureProduct', { templateId: 'bag-template', isStorable: false, tracking: 'none' })

  await fixture('stock.saveWarehouse', { id: 'wh', name: 'Kho chính', code: 'WH' })
  await fixture('stock.saveLocation', { id: 'inventory-loss', name: 'Inventory loss', usage: 'inventory' })
  await fixture('stock.adjustInventory', {
    id: 'adjust-mango',
    productId: 'mango',
    locationId: 'wh:stock',
    inventoryLocationId: 'inventory-loss',
    countedQuantity: '7',
    productUomId: 'kg',
  })
  await fixture('storage.createAttachment', {
    id: 'mango-image',
    name: 'Mango image',
    resModel: 'product.Template',
    resId: 'mango-template',
    resField: 'media',
    kind: 'url',
    url: 'https://cdn.example.test/mango.png',
    mimetype: 'image/png',
    size: 0,
    public: false,
    createdAt: '2026-09-01T00:00:00.000Z',
  })
  await fixture('product_media.attachMedia', {
    id: 'media:mango-image',
    attachmentId: 'mango-image',
    templateId: 'mango-template',
  })

  // Another company's catalogue, readable by the same person, never offered in this session.
  await fixture('uom.saveUnit', { id: 'other-kg', name: 'kg', relativeFactor: '1' }, 'other')
  await fixture(
    'product.saveTemplate',
    {
      id: 'other-mango-template',
      name: 'Xoài Úc',
      type: 'goods',
      uomId: 'other-kg',
      listPrice: '300000',
      saleOk: true,
      purchaseOk: false,
    },
    'other',
  )
  await fixture(
    'product.saveVariant',
    { id: 'other-mango', templateId: 'other-mango-template', defaultCode: 'XUC-01', combinationKey: '' },
    'other',
  )
  return app
}

const page = async (app: Awaited<ReturnType<typeof boot>>, query = '') =>
  (await app.client.json<Envelope<Page>>(`/api/staff/v1/sales/catalog${query}`)).data

test('staff catalogue offers each sellable product with price, stock and thumbnail', async (t) => {
  const app = await boot(t)
  assert.equal((await app.client.get('/api/staff/v1/sales/catalog')).status, 401)
  await app.client.login({ login: 'seller', password: 'correct horse battery' })

  const all = await page(app)
  // The company's one warehouse is where a new draft starts, so stock is counted there.
  assert.equal(all.warehouseId, 'wh')
  assert.equal(all.nextCursor, null)
  assert.deepEqual(
    all.items.map((item) => item.id),
    ['wrap', 'bag', 'mango'],
  )
  const byId = new Map(all.items.map((item) => [item.id, item]))
  assert.deepEqual(byId.get('mango'), {
    id: 'mango',
    name: 'Xoài Cát',
    kind: 'stockable',
    sku: 'XCAT-01',
    category: 'Trái cây',
    uom: { id: 'kg', name: 'kg' },
    salePrice: { currency: 'VND', amount: '120000' },
    availableQuantity: '7',
    thumbnailUrl: 'sales/catalog/mango/image?size=thumb',
  })
  // Nothing is kept in stock for a consumable or a service, so there is no figure, not a zero.
  assert.deepEqual(
    [byId.get('bag')!.availableQuantity, byId.get('bag')!.salePrice, byId.get('bag')!.thumbnailUrl],
    [null, { currency: 'VND', amount: '2000' }, null],
  )
  assert.equal(byId.get('wrap')!.kind, 'service')
  assert.equal(byId.get('wrap')!.availableQuantity, null)

  const detail = (
    await app.client.json<Envelope<{ item: Row; warehouseId: string | null }>>(
      '/api/staff/v1/sales/catalog/mango',
    )
  ).data
  assert.deepEqual(detail, { item: byId.get('mango'), warehouseId: 'wh' })
  assert.equal((await app.client.get('/api/staff/v1/sales/catalog/buy')).status, 404)
  assert.equal((await app.client.get('/api/staff/v1/sales/catalog/missing')).status, 404)
  assert.equal((await app.client.get('/api/staff/v1/sales/catalog?warehouseId=elsewhere')).status, 422)
  assert.equal((await app.client.get('/api/staff/v1/sales/catalog/mango?warehouseId=elsewhere')).status, 422)

  // The thumbnail is opened against the Staff base; a linked picture answers its own URL.
  const image = await app.client.get('/api/staff/v1/sales/catalog/mango/image?size=thumb', {
    redirect: 'manual',
  })
  assert.equal(image.status, 302)
  assert.equal(image.headers.get('location'), 'https://cdn.example.test/mango.png')
  // No picture, or not sellable: the same not-found answer as a missing product.
  for (const id of ['bag', 'buy', 'missing'])
    assert.equal((await app.client.get(`/api/staff/v1/sales/catalog/${id}/image`)).status, 404)
})

test('staff catalogue searches without accents by name or SKU and pages with a cursor', async (t) => {
  const app = await boot(t)
  await app.client.login({ login: 'seller', password: 'correct horse battery' })

  assert.deepEqual(
    (await page(app, '?query=xoai')).items.map((item) => item.id),
    ['mango'],
  )
  assert.deepEqual(
    (await page(app, '?query=XOÀI%20CAT')).items.map((item) => item.id),
    ['mango'],
  )
  assert.deepEqual(
    (await page(app, '?query=tui-01')).items.map((item) => item.id),
    ['bag'],
  )
  assert.equal((await app.client.get('/api/staff/v1/sales/catalog?query=x')).status, 422)

  const first = await page(app, '?limit=2')
  assert.deepEqual(
    first.items.map((item) => item.id),
    ['wrap', 'bag'],
  )
  assert.ok(first.nextCursor)
  const rest = await page(app, `?limit=2&cursor=${encodeURIComponent(first.nextCursor!)}`)
  assert.deepEqual(
    rest.items.map((item) => item.id),
    ['mango'],
  )
  assert.equal(rest.nextCursor, null)
})

test('staff catalogue offers only the session company products', async (t) => {
  const app = await boot(t)
  await app.client.login({ login: 'seller', password: 'correct horse battery' })

  assert.deepEqual((await page(app, '?query=XUC')).items, [])
  assert.ok(!(await page(app)).items.some((item) => item.id === 'other-mango'))
  assert.equal((await app.client.get('/api/staff/v1/sales/catalog/other-mango')).status, 404)
  assert.equal((await app.client.get('/api/staff/v1/sales/catalog/other-mango/image')).status, 404)
})

test('staff product directory keeps its price-free shape beside the catalogue', async (t) => {
  const app = await boot(t)
  await app.client.login({ login: 'seller', password: 'correct horse battery' })

  const product = await app.client.json<Envelope<Row>>('/api/staff/v1/sales/products/mango')
  assert.deepEqual(Object.keys(product.data).sort(), [
    'category',
    'id',
    'kind',
    'name',
    'readOnly',
    'sku',
    'uom',
  ])
})
