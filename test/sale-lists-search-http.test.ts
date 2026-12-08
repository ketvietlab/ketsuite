// The search-filter bar over the sales lists.
//
// Quotations, orders and invoicing policies each read a bounded collection and
// narrow it in memory, so what is worth proving over real HTTP is that the URL
// the bar writes is the URL the page reads: the query, a state preset, groups
// that accumulate, a grouped table, and a favourite that survives a round trip.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { createTestDeployment } from '@ketvietlab/ketjs/testing'
import { ketsuite } from '../apps/ketsuite/deployment.ts'

const QUOTATIONS = '/admin/sales/quotations'

const boot = async (t: TestContext) => {
  const app = await createTestDeployment(ketsuite, { worker: false })
  t.after(() => app.close())
  const scope = { company: 'acme', branches: null }
  const fixture = (name: string, input: Record<string, unknown>) => app.fixture.call(name, input, { scope })
  await fixture('partner.savePartner', { id: 'acme-party', kind: 'company', name: 'ACME' })
  await fixture('partner.savePartner', { id: 'minh', kind: 'company', name: 'Khách Minh Anh' })
  await fixture('partner.savePartner', { id: 'lan', kind: 'company', name: 'Khách Lan Chi' })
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
  await app.client.login({ login: 'admin', password: 'correct horse' })
  const call = (name: string, input: Record<string, unknown> = {}) => app.client.call(name, input)
  await call('uom.saveUnit', { id: 'unit', name: 'Đơn vị', relativeFactor: '1' })
  await call('product.saveTemplate', {
    id: 'goods',
    name: 'Ghế công thái học',
    type: 'goods',
    uomId: 'unit',
    listPrice: '3000000',
    saleOk: true,
  })
  await call('product.saveVariant', {
    id: 'chair',
    templateId: 'goods',
    defaultCode: 'GHE',
    combinationKey: '',
  })
  await call('stock.saveWarehouse', { id: 'wh', name: 'Kho chính', code: 'WH' })
  await call('sale.createOrder', { id: 'so-draft', partnerId: 'minh', warehouseId: 'wh' })
  await call('sale.createOrder', { id: 'so-cancel', partnerId: 'lan', warehouseId: 'wh' })
  await call('sale.cancelOrder', { id: 'so-cancel' })
  return app
}

type ListAnswer = {
  rows: Array<{ id: string }>
  groups: Array<{ id: string; href: string; rows?: Array<{ id: string }> }> | null
  pages: number
  next: string | null
  total: number
}

/** The islands' read: the list's address in, one page of rows out. */
const readList = async (
  app: Awaited<ReturnType<typeof boot>>,
  path: string,
  query = '',
): Promise<ListAnswer> => {
  const response = await app.client.request(`${path}/read?lang=vi`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ href: `${path}?lang=vi${query}` }),
  })
  assert.equal(response.status, 200)
  return ((await response.json()) as { value: ListAnswer }).value
}
const ids = (answer: ListAnswer) => answer.rows.map((row) => row.id)

test('sale quotations HTTP: the page is the frame and the islands read the same URL state', async (t) => {
  const app = await boot(t)

  const all = await app.client.get(`${QUOTATIONS}?lang=vi`)
  const allHtml = await all.text()
  assert.equal(all.status, 200)
  assert.match(allHtml, /data-island="backend\.row-list-controls"/)
  assert.match(allHtml, /data-island="backend\.row-list"/)
  assert.doesNotMatch(allHtml, /name="q"[^>]*data-ui="chrome-search-input"/)
  assert.doesNotMatch(allHtml, /data-row="so-draft"/, 'the server renders no rows')
  assert.deepEqual(ids(await readList(app, QUOTATIONS)).sort(), ['so-cancel', 'so-draft'])

  assert.deepEqual(ids(await readList(app, QUOTATIONS, '&q=Lan')), ['so-cancel'])
  assert.deepEqual(ids(await readList(app, QUOTATIONS, '&preset=draft')), ['so-draft'])
  // Alternatives within one group, so asking for both keeps both quotations.
  assert.deepEqual(ids(await readList(app, QUOTATIONS, '&preset=draft&preset=cancel')).sort(), [
    'so-cancel',
    'so-draft',
  ])

  const grouped = await readList(app, QUOTATIONS, '&group=state')
  assert.ok(grouped.groups?.length, 'grouped, the answer carries groups')
  assert.deepEqual(grouped.rows, [])
  const open = grouped.groups![0]!
  assert.ok(open.href, 'a group must be expandable')
  const expanded = await app.client.request(`${QUOTATIONS}/read?lang=vi`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ href: open.href }),
  })
  const groups = ((await expanded.json()) as { value: ListAnswer }).value.groups!
  assert.ok(groups.some((group) => group.rows?.length))
})

test('sale lists HTTP: the read answers only for the list it belongs to and for who may list', async (t) => {
  const app = await boot(t)
  const foreign = await app.client.request(`${QUOTATIONS}/read?lang=vi`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ href: '/admin/sales/orders?lang=vi' }),
  })
  assert.equal(foreign.status, 400)
  const get = await app.client.request(`/admin/sales/orders/read?lang=vi`, { method: 'GET' })
  assert.equal(get.status, 405)
})

test('sale lists HTTP: the bar applies and saves searches through the shared functions', async (t) => {
  const app = await boot(t)
  const returnTo = `${QUOTATIONS}?lang=vi`

  const applied = await app.client.call<{ href: string }>('sale_backend.applySearchFilter', {
    listKey: 'sale.quotations',
    returnTo,
    query: 'Minh',
    facets: [{ id: 'preset:draft', type: 'filter', label: 'Draft' }],
    groupBy: ['state'],
    customFilters: [],
  })
  const href = new URL(applied.value.href, 'http://ket.local')
  assert.equal(href.pathname, QUOTATIONS)
  assert.equal(href.searchParams.get('q'), 'Minh')
  assert.deepEqual(href.searchParams.getAll('preset'), ['draft'])
  assert.deepEqual(href.searchParams.getAll('group'), ['state'])

  // A name no screen text carries: the quotation Help speaks of drafts too.
  const favorite = await app.client.call<{ id: string }>('sale_backend.saveSearchFavorite', {
    name: 'Nháp của Minh',
    isDefault: true,
    state: {
      listKey: 'sale.quotations',
      returnTo,
      facets: [{ id: 'preset:draft', type: 'filter', label: 'Draft' }],
      groupBy: [],
      customFilters: [],
    },
  })
  const reopened = await app.client.call<{ href: string }>('sale_backend.applySearchFilter', {
    listKey: 'sale.quotations',
    returnTo,
    favoriteId: favorite.value.id,
    facets: [],
    groupBy: [],
    customFilters: [],
  })
  assert.deepEqual(new URL(reopened.value.href, 'http://ket.local').searchParams.getAll('preset'), ['draft'])
  assert.match(await (await app.client.get(returnTo)).text(), /Nháp của Minh/)

  await app.client.call('sale_backend.deleteSearchFavorite', {
    listKey: 'sale.quotations',
    id: favorite.value.id,
  })
  assert.doesNotMatch(await (await app.client.get(returnTo)).text(), /Nháp của Minh/)
})

test('sale lists HTTP: every sales list carries the bar', async (t) => {
  const app = await boot(t)
  for (const path of ['/admin/sales/quotations', '/admin/sales/orders']) {
    const response = await app.client.get(`${path}?lang=vi`)
    const html = await response.text()
    assert.equal(response.status, 200, path)
    assert.match(html, /data-island="backend\.row-list-controls"/, path)
    assert.doesNotMatch(html, /name="q"[^>]*data-ui="chrome-search-input"/, path)
  }
})

test('sales orders page is bounded and customer search finds orders beyond the first page', async (t) => {
  const app = await boot(t)
  for (let i = 0; i < 61; i++)
    await app.client.call('sale.createOrder', {
      id: `paged-${String(i).padStart(3, '0')}`,
      partnerId: i === 0 ? 'lan' : 'minh',
      warehouseId: 'wh',
    })
  await app.fixture.withTenant('', async ({ adapter }) => {
    await adapter.run(
      "UPDATE sale_order SET state = 'sale', \"dateOrder\" = '2026-10-04T00:00:00.000Z' WHERE id LIKE 'paged-%'",
    )
  })
  const state = {
    presets: [],
    filters: [],
    groupBy: [],
    sort: [{ key: 'dateOrder', dir: 'desc' }],
    openGroups: [],
    groupPages: {},
    page: 1,
    includeArchived: false,
  }
  const page = await app.client.call('sale.listOrders', { state: 'sale', listState: state })
  assert.equal((page.value as { rows: Array<{ id: string }>; total: number }).rows.length, 50)
  assert.equal((page.value as { rows: Array<{ id: string }>; total: number }).total, 61)
  const last = await app.client.call('sale.listOrders', { state: 'sale', listState: { ...state, page: 2 } })
  assert.equal((last.value as { rows: Array<{ id: string }>; total: number }).rows.length, 11)
  const search = await app.client.call('sale.listOrders', {
    state: 'sale',
    listState: { ...state, q: 'Lan Chi' },
  })
  assert.equal((search.value as { rows: Array<{ id: string }>; total: number }).total, 1)
  assert.equal((search.value as { rows: Array<{ id: string }>; total: number }).rows[0].id, 'paged-000')
  const filtered = await app.client.call('sale.listOrders', {
    state: 'sale',
    listState: {
      ...state,
      filters: [{ kind: 'rule', field: 'partnerName', operator: 'contains', value: 'Lan' }],
    },
  })
  assert.equal((filtered.value as { rows: Array<{ id: string }>; total: number }).total, 1)
  const groupState = { ...state, groupBy: [{ key: 'partnerName' }] }
  const grouped = await app.client.call('sale.listOrders', {
    state: 'sale',
    listState: groupState,
    listMode: 'groups',
  })
  assert.equal((grouped.value as unknown[]).length, 2)
  const child = await app.client.call('sale.listOrders', {
    state: 'sale',
    listState: groupState,
    path: ['lan'],
  })
  assert.equal((child.value as { total: number }).total, 1)
  const locked = await app.client.call('sale.listOrders', {
    state: 'sale',
    listState: { ...state, presets: ['locked'] },
  })
  assert.equal((locked.value as { total: number }).total, 0)
  const first = await readList(app, '/admin/sales/orders')
  assert.equal(first.rows.length, 50)
  assert.equal(first.total, 61)
  assert.equal(first.pages, 2)
  assert.match(String(first.next), /page=2/)
  assert.ok(!ids(first).includes('paged-000'), 'the customer search target is beyond the first page')
  assert.deepEqual(ids(await readList(app, '/admin/sales/orders', '&q=Lan')), ['paged-000'])
  assert.equal((await readList(app, '/admin/sales/orders', '&page=2')).rows.length, 11)
})
