import { createCommerceTestDeployment as createTestDeployment } from './commerce-test-deployment.ts'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import type { Row } from '@ketvietlab/ketjs'
import { ketsuite } from '../apps/ketsuite/deployment.ts'

const SCOPE = { company: 'acme', branches: null }
type HttpCall = <T = unknown>(name: string, input?: Record<string, unknown>) => Promise<{ value: T }>

async function bootSuite(t: TestContext) {
  const e2e = await createTestDeployment(ketsuite, { worker: false })
  t.after(() => e2e.close())
  const fixture = (name: string, input: Record<string, unknown>) =>
    e2e.fixture.call(name, input, { scope: SCOPE })

  await fixture('partner.savePartner', { id: 'acme-party', kind: 'company', name: 'ACME' })
  await fixture('company.saveCompany', {
    id: 'acme',
    partnerId: 'acme-party',
    currency: 'VND',
  })
  await fixture('user.createUser', {
    id: 'admin',
    login: 'admin',
    password: 'correct horse',
    name: 'Administrator',
    defaultCompanyId: 'acme',
    superuser: true,
  })
  await fixture('user.grantCompany', {
    id: 'admin:acme',
    userId: 'admin',
    companyId: 'acme',
  })
  await e2e.client.login({ login: 'admin', password: 'correct horse' })

  const call = <T = unknown>(name: string, input: Record<string, unknown> = {}) =>
    e2e.client.call<T>(name, input)
  return { e2e, call }
}

async function seedProduct(call: HttpCall) {
  await call('uom.saveUnit', { id: 'unit', name: 'Unit', relativeFactor: '1' })
  await call('product.saveTemplate', {
    id: 'tpl',
    name: 'Áo thun',
    type: 'goods',
    uomId: 'unit',
    listPrice: '100.00',
  })
  await call('product.saveVariant', {
    id: 'p1',
    templateId: 'tpl',
    defaultCode: 'AO',
    combinationKey: '',
  })
}

test('product catalogue: uses SearchFilter and preserves a four-field group pipeline in the URL', async (t) => {
  const { e2e, call } = await bootSuite(t)
  await seedProduct(call)

  const page = await e2e.client.get('/admin/product/templates?lang=vi', {
    headers: { accept: 'text/html' },
  })
  assert.equal(page.status, 200)
  const html = await page.text()
  // The tab is named after the screen, in the viewer's language.
  assert.match(html, /<title>Sản phẩm<\/title>/)
  // The page is the frame and the list island in its loading state; rows come from the read.
  assert.match(html, /data-island="product\.template-list"/)
  assert.match(html, /data-ui="search-filter"/)
  assert.doesNotMatch(html, /data-ui="ft-row" data-row="tpl"/)
  assert.doesNotMatch(html, /data-ui="chrome-search"/)
  // With stock installed and readable, stock answers the list.
  assert.match(html, /stock_backend\.searchProductTemplates/)
  type Group = { href: string; open: boolean; groups?: Group[]; rows?: Array<{ id: string }> }
  type Answer = { rows: Array<{ id: string; listPrice: string }>; groups: Group[] | null }
  const read = async (href: string) =>
    (await call<Answer>('stock_backend.searchProductTemplates', { href })).value
  const first = await read('/admin/product/templates?lang=vi')
  assert.deepEqual(
    first.rows.map((row) => row.id),
    ['tpl'],
  )
  assert.equal(Number(first.rows[0]!.listPrice), 100)

  const href = (
    await call<{ href: string }>('product_backend.applySearchFilter', {
      returnTo: '/admin/product/templates?lang=vi',
      facets: [],
      groupBy: ['categoryId', 'active', 'saleOk', 'purchaseOk'],
      customFilters: [],
    })
  ).value.href
  const grouped = new URL(href, 'http://ket.local')
  assert.deepEqual(grouped.searchParams.getAll('group'), ['categoryId', 'active', 'saleOk', 'purchaseOk'])
  assert.equal(grouped.searchParams.get('lang'), 'vi')
  let groupHref = href
  for (let depth = 0; depth < 4; depth++) {
    let level = (await read(groupHref)).groups
    for (let up = 0; up < depth; up++) level = level?.[0]?.groups ?? null
    const closed = level?.find((group) => !group.open)
    assert.ok(closed, `grouping level ${depth + 1} must be expandable`)
    groupHref = closed.href
  }
  let leaf = (await read(groupHref)).groups
  for (let up = 0; up < 3; up++) leaf = leaf?.[0]?.groups ?? null
  assert.deepEqual(
    leaf?.[0]?.rows?.map((row) => row.id),
    ['tpl'],
  )

  const favorite = await call<{ id: string }>('product_backend.saveSearchFavorite', {
    name: 'Nhóm sản phẩm để kiểm thử',
    isDefault: true,
    state: {
      returnTo: '/admin/product/templates?lang=vi',
      facets: [],
      groupBy: ['categoryId', 'active', 'saleOk', 'purchaseOk'],
      customFilters: [],
    },
  })
  const favoriteHref = (
    await call<{ href: string }>('product_backend.applySearchFilter', {
      returnTo: '/admin/product/templates?lang=vi',
      favoriteId: favorite.value.id,
      facets: [],
      groupBy: [],
      customFilters: [],
    })
  ).value.href
  assert.deepEqual(new URL(favoriteHref, 'http://ket.local').searchParams.getAll('group'), [
    'categoryId',
    'active',
    'saleOk',
    'purchaseOk',
  ])

  const cleared = (
    await call<{ href: string }>('product_backend.applySearchFilter', {
      returnTo: favoriteHref,
      facets: [],
      groupBy: [],
      customFilters: [],
    })
  ).value.href
  assert.equal(new URL(cleared, 'http://ket.local').searchParams.has('favorite'), false)
  assert.equal((await read(cleared)).groups, null)

  const typed = (
    await call<{ href: string }>('product_backend.applySearchFilter', {
      returnTo: '/admin/product/templates',
      query: 'Áo thun',
      facets: [],
      groupBy: ['type'],
    })
  ).value.href
  assert.equal(new URL(typed, 'http://ket.local').searchParams.get('q'), 'Áo thun')

  // The list sends its apply input (list key and return route) with these calls, as the browser does.
  const fromList = { listKey: 'product.templates', returnTo: favoriteHref, id: favorite.value.id }
  await call('product_backend.setDefaultSearchFavorite', fromList)
  await call('product_backend.deleteSearchFavorite', fromList)
  const deletedFavorite = (
    await call<{ href: string }>('product_backend.applySearchFilter', {
      returnTo: '/admin/product/templates',
      favoriteId: favorite.value.id,
      facets: [],
      groupBy: [],
    })
  ).value.href
  assert.deepEqual(new URL(deletedFavorite, 'http://ket.local').searchParams.getAll('group'), [])
})

test('product-stock-e2e: UoM, variants, media and pricing cross real HTTP', async (t) => {
  const { e2e, call } = await bootSuite(t)
  await seedProduct(call)

  await call('uom.saveUnit', {
    id: 'dozen',
    name: 'Dozen',
    relativeUomId: 'unit',
    relativeFactor: '12',
  })
  const units = (await call<Row[]>('uom.listUnits', { rootId: 'unit' })).value
  assert.deepEqual(
    units.map((row) => [row.id, row.absoluteFactor]),
    [
      ['unit', '1'],
      ['dozen', '12'],
    ],
  )

  await call('product.setCost', { productId: 'p1', standardPrice: '60.25' })
  await call('product.saveAttribute', { id: 'color', name: 'Màu' })
  await call('product.saveAttributeValue', { id: 'red', attributeId: 'color', name: 'Đỏ' })
  await call('product.saveAttributeValue', { id: 'blue', attributeId: 'color', name: 'Xanh' })
  await call('product.saveAttributeLine', {
    id: 'tpl:color',
    templateId: 'tpl',
    attributeId: 'color',
    valueIds: ['red', 'blue'],
  })
  // P27: the product's one SKU (p1) takes the first combination; only the second is new.
  assert.equal((await call<Row>('product.generateVariants', { templateId: 'tpl' })).value.created, 1)
  assert.equal((await call<Row>('product.generateVariants', { templateId: 'tpl' })).value.created, 0)

  for (const [id, name] of [
    ['front', 'Mặt trước'],
    ['back', 'Mặt sau'],
  ]) {
    await call('storage.createAttachment', {
      id,
      name,
      resModel: 'product.Template',
      resId: 'tpl',
      resField: 'media',
      kind: 'url',
      url: `https://cdn.example.test/${id}.png`,
      mimetype: 'image/png',
      size: 0,
      public: false,
      createdAt: '2026-08-20T00:00:00.000Z',
    })
    await call('product_media.attachMedia', {
      id: `media:${id}`,
      attachmentId: id,
      templateId: 'tpl',
      alt: name,
    })
  }
  await call('product_media.setPrimary', { id: 'media:back' })
  await call('product_media.reorderMedia', {
    templateId: 'tpl',
    ids: ['media:back', 'media:front'],
  })
  const media = (await call<Row[]>('product_media.listMedia', { templateId: 'tpl' })).value
  assert.deepEqual(
    media.map((row) => [row.id, row.primary]),
    [
      ['media:back', true],
      ['media:front', false],
    ],
  )

  // The template page adds a picture as its command does (screens/template/commands.ts `addImage`):
  // the file is stored first, then attached to the product.
  const uploadForm = new FormData()
  for (const [key, value] of Object.entries({
    resModel: 'product.Template',
    resId: 'tpl',
    resField: 'media',
    public: 'false',
  }))
    uploadForm.set(key, value)
  uploadForm.set(
    'file',
    new File(
      [
        Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2n0cAAAAASUVORK5CYII=',
          'base64',
        ),
      ],
      'Ảnh tải lên.png',
      { type: 'image/png' },
    ),
  )
  const uploadedResponse = await e2e.client.post('/files', uploadForm)
  assert.equal(uploadedResponse.status, 201, await uploadedResponse.clone().text())
  const stored = (await uploadedResponse.json()) as { id: string; name: string }
  await call('product_media.attachMedia', {
    id: stored.id,
    attachmentId: stored.id,
    templateId: 'tpl',
    alt: stored.name,
    primary: true,
  })
  const afterUpload = (await call<Row[]>('product_media.listMedia', { templateId: 'tpl' })).value
  const uploadedMedia = afterUpload.find((row) => (row.attachment as Row | undefined)?.kind === 'stored')
  assert.ok(uploadedMedia)
  assert.equal((uploadedMedia.attachment as Row).mimetype, 'image/png')
  const downloadedImage = await e2e.client.get(`/files/${uploadedMedia.attachmentId}`)
  assert.equal(downloadedImage.status, 200)
  assert.equal(downloadedImage.headers.get('content-type'), 'image/png')
  // The screens read it through the product's own route, which serves product images and nothing else.
  const productImage = await e2e.client.get(`/admin/product/images/${uploadedMedia.attachmentId}?size=thumb`)
  assert.equal(productImage.status, 200)
  assert.equal(productImage.headers.get('content-type'), 'image/png')
  assert.equal(productImage.headers.get('cache-control'), 'private, no-store')
  await call('storage.createAttachment', {
    id: 'not-a-product-image',
    name: 'Contract.pdf',
    kind: 'url',
    url: 'https://cdn.example/contract.pdf',
    mimetype: 'application/pdf',
    size: 0,
    public: false,
    createdAt: new Date().toISOString(),
  })
  assert.equal((await e2e.client.get('/files/not-a-product-image', { redirect: 'manual' })).status, 302)
  assert.equal(
    (await e2e.client.get('/admin/product/images/not-a-product-image', { redirect: 'manual' })).status,
    404,
  )

  await call('pricing.savePricelist', { id: 'retail', name: 'Bán lẻ' })
  await call('pricing.savePricelistItem', {
    id: 'global',
    pricelistId: 'retail',
    appliedOn: '3_global',
    computePrice: 'fixed',
    fixedPrice: '95',
  })
  await call('pricing.savePricelistItem', {
    id: 'variant',
    pricelistId: 'retail',
    appliedOn: '0_product_variant',
    productId: 'p1',
    computePrice: 'percentage',
    percentPrice: '10',
    minQuantity: '2',
  })
  assert.equal(
    (await call<Row>('pricing.priceFor', { pricelistId: 'retail', productId: 'p1', quantity: '1' })).value
      .price,
    '95',
  )
  assert.equal(
    (await call<Row>('pricing.priceFor', { pricelistId: 'retail', productId: 'p1', quantity: '2' })).value
      .price,
    '90',
  )

  // General and Variants are rendered client side by the product.template record
  // (see product_backend/screens/template/page.tsx), so creation, editing and
  // stock config go through the domain functions directly instead of a
  // page form — the record's commands call the very same functions.
  const invalidStockConfig = await call<Row>('stock.configureProduct', {
    templateId: 'tpl',
    isStorable: false,
    tracking: 'lot',
  })
  assert.equal(invalidStockConfig.value.ok, false)
  const configAfterInvalid = await call<Row>('stock.getProductConfig', { templateId: 'tpl' })
  assert.equal(configAfterInvalid.value.isStorable, false)
  assert.equal(configAfterInvalid.value.tracking, 'none')

  const newTemplateId = randomUUID()
  const createdTemplate = await call<Row>('product.saveTemplate', {
    id: newTemplateId,
    name: 'Sản phẩm từ form',
    type: 'goods',
    uomId: 'unit',
    listPrice: '250000',
    saleOk: true,
    purchaseOk: true,
    description: 'Được tạo qua HTTP E2E.',
  })
  assert.equal(createdTemplate.value.ok, true)
  assert.equal(
    ((await call<Row>('product.getTemplate', { id: newTemplateId })).value as Row).name,
    'Sản phẩm từ form',
  )
  const createdConfig = await call<Row>('stock.configureProduct', {
    templateId: newTemplateId,
    isStorable: true,
    tracking: 'none',
  })
  assert.equal(createdConfig.value.ok, true)

  // The old "save this search" address opens the saved-filter record modal over the list,
  // and the list's server markup carries no favorite form.
  const favoriteRedirect = await e2e.client.get(
    '/admin/product/templates/favorites/new?returnTo=%2Fadmin%2Fproduct%2Ftemplates%3Fq%3DAO&lang=vi',
    { headers: { accept: 'text/html' }, redirect: 'manual' },
  )
  assert.equal(favoriteRedirect.status, 303)
  assert.equal(
    favoriteRedirect.headers.get('location'),
    '/admin/product/templates?q=AO&lang=vi&record=product.savedFilter%3Anew',
  )
  const listPage = await e2e.client.get('/admin/product/templates?lang=vi&record=product.savedFilter%3Anew', {
    headers: { accept: 'text/html' },
  })
  assert.doesNotMatch(await listPage.text(), /product-favorite-create-form/)

  // A template is its own page: the server renders the RecordPage in its loading
  // state around the client-rendered `product.template-page` island (Media is
  // still a server-rendered page, checked below).
  const templatePage = await e2e.client.get('/admin/product/templates/tpl?lang=vi', {
    headers: { accept: 'text/html' },
    redirect: 'manual',
  })
  assert.equal(templatePage.status, 200)
  const templateHtml = await templatePage.text()
  assert.match(templateHtml, /data-island="product\.template-page"/)
  assert.match(templateHtml, /data-ui="record-page"/)
  assert.match(templateHtml, /<title>Áo thun<\/title>/)
  assert.doesNotMatch(templateHtml, /data-island="product\.template-modal"/)

  const createPage = await e2e.client.get('/admin/product/templates/new?lang=vi', {
    headers: { accept: 'text/html' },
    redirect: 'manual',
  })
  assert.equal(createPage.status, 200)
  assert.match(await createPage.text(), /data-island="product\.template-page"/)
  const missingPage = await e2e.client.get('/admin/product/templates/missing?lang=vi', {
    headers: { accept: 'text/html' },
    redirect: 'manual',
  })
  assert.equal(missingPage.status, 404)

  // Links from the record-modal era land on the page, tab and language kept.
  const legacyRedirect = await e2e.client.get(
    '/admin/product/templates?record=product.template%3Atpl&tab=variants&lang=vi',
    { headers: { accept: 'text/html' }, redirect: 'manual' },
  )
  assert.equal(legacyRedirect.status, 303)
  const legacyLocation = new URL(legacyRedirect.headers.get('location') ?? '', 'http://ket.local')
  assert.equal(legacyLocation.pathname, '/admin/product/templates/tpl')
  assert.equal(legacyLocation.searchParams.get('tab'), 'variants')
  assert.equal(legacyLocation.searchParams.get('lang'), 'vi')

  // Saving an existing product names the revision it read; the refused save below must be
  // refused for its empty name, not for a missing revision.
  const readTemplate = (await call<Row>('product.getTemplate', { id: 'tpl' })).value as Row
  const invalidSave = await call<Row>('product.saveTemplate', {
    id: 'tpl',
    name: '',
    type: 'goods',
    uomId: 'unit',
    listPrice: '999.00',
    expectedRevisionId: readTemplate.revisionId,
  })
  assert.equal(invalidSave.value.ok, false)
  assert.equal(((await call<Row>('product.getTemplate', { id: 'tpl' })).value as Row).name, 'Áo thun')

  const savedTemplate = await call<Row>('product.saveTemplate', {
    id: 'tpl',
    name: 'Áo thun',
    type: 'goods',
    uomId: 'unit',
    listPrice: '100.00',
    saleOk: true,
    purchaseOk: true,
    expectedRevisionId: readTemplate.revisionId,
  })
  assert.equal(savedTemplate.value.ok, true, JSON.stringify(savedTemplate.value))

  // A link to the earlier server-rendered Media tab opens the template page, whose General tab
  // holds the pictures; the page's context carries all three.
  const mediaPage = await e2e.client.get('/admin/product/templates/tpl?tab=media&lang=vi', {
    headers: { accept: 'text/html' },
  })
  assert.equal(mediaPage.status, 200)
  const mediaHtml = await mediaPage.text()
  assert.match(mediaHtml, /data-island="product\.template-page"/)
  assert.match(mediaHtml, /&quot;tab&quot;:&quot;general&quot;/)
  assert.doesNotMatch(mediaHtml, /data-ui="media"|product\.media-upload/)
  const pictures = (
    (await (await e2e.client.get('/admin/product/templates/tpl/context?lang=vi')).json()) as {
      data: { images: unknown[] }
    }
  ).data.images
  assert.equal(pictures.length, 3)

  const variantPath = '/admin/product/templates/tpl/variants/p1'
  const variantPage = await e2e.client.get(`${variantPath}?tab=general&lang=vi`, {
    headers: { accept: 'text/html' },
  })
  assert.equal(variantPage.status, 200)
  const variantHtml = await variantPage.text()
  assert.match(variantHtml, /data-island="product\.variant-page"/)
  assert.doesNotMatch(variantHtml, /id="product-variant-form"/)

  const variantSaved = await e2e.client.post(
    `${variantPath}?lang=vi`,
    JSON.stringify({
      defaultCode: 'AO-UPDATED',
      barcode: '8938500000102',
      weight: '0.25',
      volume: '0.1',
      standardPrice: '61.50',
      uomId: 'unit',
      uomBarcode: '8938500000119',
    }),
    { headers: { 'content-type': 'application/json' } },
  )
  assert.equal(variantSaved.status, 200)
  assert.deepEqual(await variantSaved.json(), { ok: true, value: { id: 'p1' } })
  const variantContext = await e2e.client.get(`${variantPath}/context?lang=vi`)
  const { data: variantData } = (await variantContext.json()) as {
    data: {
      record: Row
      unitPicker: { manager: { listInput: Row } }
      collaboration: Array<{ id: string; island: string }>
    }
  }
  assert.equal(variantData.record.defaultCode, 'AO-UPDATED')
  assert.deepEqual(variantData.unitPicker.manager.listInput, { rootId: 'unit' })
  // The rail's islands are named by the context and placed by the page on `product.Product`.
  assert.deepEqual(variantData.collaboration.map((entry) => entry.island).sort(), [
    'activity.record',
    'mail.chatter',
  ])

  // Without `product.cost` the form has no cost field, and saving it must not
  // write zero over the cost it never showed.
  const withoutCost = await e2e.client.post(
    `${variantPath}?lang=vi`,
    JSON.stringify({ defaultCode: 'AO-UPDATED', weight: '0.25', volume: '0.1', uomId: 'unit' }),
    { headers: { 'content-type': 'application/json' } },
  )
  assert.equal(withoutCost.status, 200)
  const kept = await call<{ cost: { standardPrice: string } | null }>('product.getVariant', { id: 'p1' })
  assert.equal(Number(kept.value.cost?.standardPrice), 61.5)

  const attributesPage = await e2e.client.get('/admin/product/attributes?lang=vi', {
    headers: { accept: 'text/html' },
  })
  assert.equal(attributesPage.status, 200)
  const attributesHtml = await attributesPage.text()
  assert.match(attributesHtml, /data-ui="faifo-table"/)
  assert.match(attributesHtml, /data-island="product\.attribute-modal"/)
  // The attributes screen owns its controls island (screens/attributes/list.tsx) and draws
  // the shared list chrome inside it (search form plus compact filter menus), rather than
  // mounting backend.search-filter.
  assert.match(attributesHtml, /data-island="product\.attribute-controls"/)
  assert.match(attributesHtml, /data-ui="list-search"[^>]*role="search"/)
  assert.match(attributesHtml, /data-ui="menu"[^>]*data-size="compact"/)
  assert.doesNotMatch(attributesHtml, /data-ui="chrome-search"/)
  assert.match(attributesHtml, /record=product.attribute%3Anew/)
  // The page only holds the loading table; the rows, with the links that open each record,
  // come from the paged read the results island calls (screens/attributes/read.ts).
  assert.match(attributesHtml, /data-island="product\.attribute-results"[^>]*>[\s\S]*?data-loading="true"/)
  const attributeRows = await call<{ rows: Row[] }>('product_backend.searchAttributes', {
    href: '/admin/product/attributes?lang=vi',
  })
  assert.match(JSON.stringify(attributeRows.value.rows), /record=product.attribute%3Acolor/)
  assert.doesNotMatch(attributesHtml, /id="product-attribute-create"|data-ui="card-grid"/)
  assert.doesNotMatch(attributesHtml, /data-island="mail\.chatter"/)

  // Attributes are created through the record modal's draft command; the page no longer takes a form post.
  const invalidAttribute = (
    await call<{ ok: boolean }>('product.saveAttributeDraft', {
      id: 'blank',
      name: '   ',
      sequence: 20,
      displayType: 'pills',
      createVariant: 'always',
      values: [],
    })
  ).value
  assert.equal(invalidAttribute.ok, false)
  assert.equal((await call<Row[]>('product.listAttributes')).value.length, 1)

  const invalidAttributeValue = await e2e.client.post(
    '/admin/product/attributes/color/values?lang=vi',
    new URLSearchParams({ name: '   ', sequence: '20' }),
    { headers: { accept: 'text/html' }, redirect: 'manual' },
  )
  // The list screen shows no inline error any more; the value route still refuses with the redirect.
  assert.equal(invalidAttributeValue.status, 303)
  assert.equal(invalidAttributeValue.headers.get('location'), '/admin/product/attributes?invalid=1&lang=vi')
  const attributesAfterInvalidValue = (await call<Array<Row & { values: Row[] }>>('product.listAttributes'))
    .value
  assert.equal(attributesAfterInvalidValue.find((row) => row.id === 'color')?.values.length, 2)

  const createdAttribute = (
    await call<{ ok: boolean }>('product.saveAttributeDraft', {
      id: 'finish',
      name: 'Hoàn thiện',
      sequence: 20,
      displayType: 'pills',
      createVariant: 'no_variant',
      values: [],
    })
  ).value
  assert.equal(createdAttribute.ok, true)
  assert.equal((await call<Row[]>('product.listAttributes')).value.length, 2)

  const pricingPage = await e2e.client.get('/admin/pricing/pricelists/retail?lang=vi', {
    headers: { accept: 'text/html' },
  })
  assert.equal(pricingPage.status, 200)
  // The pricelist is a record page (#1269): the server sends the page island, its context the record.
  assert.match(await pricingPage.text(), /pricing\.pricelist-page/)
  const pricingContext = await e2e.client.get('/admin/pricing/pricelists/retail/context?lang=vi', {
    headers: { accept: 'application/json' },
  })
  assert.equal(pricingContext.status, 200)
  assert.match(await pricingContext.text(), /Bán lẻ/)
})

test('product-stock-e2e: inventory, reservation, partial completion and backorder cross HTTP', async (t) => {
  const { e2e, call } = await bootSuite(t)
  await seedProduct(call)
  await call('uom.saveUnit', {
    id: 'dozen',
    name: 'Dozen',
    relativeUomId: 'unit',
    relativeFactor: '12',
  })
  await call('stock.configureProduct', { templateId: 'tpl', isStorable: true, tracking: 'none' })
  await call('product.saveTemplate', {
    id: 'service-template',
    name: 'Dịch vụ tư vấn',
    type: 'service',
    uomId: 'unit',
    listPrice: '100',
  })
  await call('product.saveVariant', {
    id: 'service-variant',
    templateId: 'service-template',
    defaultCode: 'SERVICE',
    combinationKey: '',
  })
  assert.deepEqual(
    (await call<Row[]>('stock.listStorableProducts')).value.map((row) => row.id),
    ['tpl'],
  )
  await call('stock.saveWarehouse', { id: 'wh', name: 'Kho chính', code: 'WH' })
  await call('stock.saveLocation', { id: 'inventory', name: 'Inventory', usage: 'inventory' })

  const warehousesPage = await e2e.client.get('/admin/stock/warehouses?lang=vi', {
    headers: { accept: 'text/html' },
  })
  const warehousesHtml = await warehousesPage.text()
  assert.match(warehousesHtml, /data-ui="list-page"/)
  assert.doesNotMatch(warehousesHtml, /id="warehouse-create-form"/)
  assert.match(warehousesHtml, /href="\/admin\/stock\/warehouses\?lang=vi&amp;record=stock\.warehouse%3Anew"/)
  assert.match(warehousesHtml, /Lô hàng đến/)
  assert.match(warehousesHtml, /Kho chính/)
  assert.doesNotMatch(warehousesHtml, /data-island="mail\.chatter"/)
  const warehouseCreatePage = await e2e.client.get('/admin/stock/warehouses/new?lang=vi', {
    headers: { accept: 'text/html' },
  })
  const warehouseCreateHtml = await warehouseCreatePage.text()
  assert.match(warehouseCreateHtml, /data-ui="modal-layer" data-route-modal="true"/)
  assert.match(warehouseCreateHtml, /id="warehouse-create-form"/)
  assert.match(warehouseCreateHtml, /data-scope="warehouse-create"/)
  assert.match(warehouseCreateHtml, /name="receptionSteps" autocomplete="off" value="one_step"/)
  assert.match(warehouseCreateHtml, /name="deliverySteps" autocomplete="off" value="pick_pack_ship"/)
  assert.doesNotMatch(warehouseCreateHtml, /data-island="mail\.chatter"/)
  await e2e.client.form<string>('/admin/stock/warehouses/new?lang=vi', {
    name: 'Kho phụ form',
    code: 'WH2',
    receptionSteps: 'two_steps',
    deliverySteps: 'pick_ship',
  })
  assert.equal(
    (await call<Row[]>('stock.listWarehouses', {})).value.some((row) => row.code === 'WH2'),
    true,
  )

  const locationsPage = await e2e.client.get('/admin/stock/locations?lang=vi', {
    headers: { accept: 'text/html' },
  })
  const locationsHtml = await locationsPage.text()
  assert.match(locationsHtml, /data-ui="list-page"/)
  assert.doesNotMatch(locationsHtml, /id="location-create-form"/)
  assert.match(locationsHtml, /href="\/admin\/stock\/locations\?lang=vi&amp;record=stock\.location%3Anew"/)
  assert.match(locationsHtml, /Kho chính \/ Tồn kho/)
  assert.match(locationsHtml, /Loại vị trí/)
  assert.match(locationsHtml, /Vị trí nội bộ/)
  assert.doesNotMatch(locationsHtml, /data-island="mail\.chatter"/)
  const locationCreatePage = await e2e.client.get('/admin/stock/locations/new?lang=vi', {
    headers: { accept: 'text/html' },
  })
  const locationCreateHtml = await locationCreatePage.text()
  assert.match(locationCreateHtml, /data-ui="modal-layer" data-route-modal="true"/)
  assert.match(locationCreateHtml, /id="location-create-form"/)
  assert.match(locationCreateHtml, /data-scope="location-create"/)
  assert.match(locationCreateHtml, /Kho chính \/ Tồn kho/)
  assert.doesNotMatch(locationCreateHtml, /data-island="mail\.chatter"/)
  await e2e.client.form<string>('/admin/stock/locations/new?lang=vi', {
    name: 'Kệ HTTP',
    parentId: 'wh:stock',
    usage: 'internal',
    warehouseId: 'wh',
  })
  assert.equal(
    (await call<Row[]>('stock.listLocations', {})).value.some((row) => row.name === 'Kệ HTTP'),
    true,
  )

  const adjustment = (
    await call<Row>('stock.adjustInventory', {
      id: 'adjust:1',
      productId: 'p1',
      locationId: 'wh:stock',
      inventoryLocationId: 'inventory',
      countedQuantity: '10',
      productUomId: 'unit',
    })
  ).value
  assert.equal(adjustment.ok, true)
  assert.ok(adjustment.pickingId)
  assert.equal(
    (await call<Row>('stock.getPicking', { id: String(adjustment.pickingId) })).value.state,
    'done',
  )

  await call('stock.createPicking', {
    id: 'pick1',
    name: 'WH/OUT/1',
    pickingTypeId: 'wh:outgoing',
  })
  await call('stock.addMove', {
    id: 'move1',
    name: 'Áo thun',
    pickingId: 'pick1',
    productId: 'p1',
    productUomId: 'unit',
    productUomQty: '8',
  })
  await call('stock.confirmPicking', { id: 'pick1' })
  assert.deepEqual((await call('stock.reserveMove', { id: 'move1' })).value, {
    ok: true,
    reserved: '8',
    state: 'assigned',
  })
  const reserved = (await call<Row>('stock.getPicking', { id: 'pick1' })).value
  const line = ((reserved.moves as Row[])[0]!.lines as Row[])[0]!
  const completion = (
    await call<Row>('stock.completePicking', {
      id: 'pick1',
      quantities: [{ moveLineId: line.id, quantity: 5 }],
      createBackorder: true,
    })
  ).value
  assert.ok(completion.backorderId)
  const quant = (await call<Row[]>('stock.listQuants', { productId: 'p1', locationId: 'wh:stock' })).value[0]!
  assert.deepEqual([quant.quantity, quant.reservedQuantity], ['5', '0'])
  assert.equal(
    (await call<Row>('stock.forecast', { productId: 'p1', warehouseId: 'wh' })).value.forecast,
    '2',
  )

  const inventoryPage = await e2e.client.get('/admin/stock/inventory?lang=vi', {
    headers: { accept: 'text/html' },
  })
  const inventoryHtml = await inventoryPage.text()
  assert.match(inventoryHtml, /data-ui="list-page"/)
  assert.match(inventoryHtml, /record=stock.count%3Anew/)
  assert.match(inventoryHtml, /data-ui="ft-grid"/)
  assert.match(inventoryHtml, /Áo thun/)
  assert.match(inventoryHtml, /Kiểm kê/)
  assert.doesNotMatch(inventoryHtml, /data-island="mail\.chatter"/)
  await e2e.client.form<string>('/admin/stock/inventory?lang=vi', {
    productId: 'p1',
    locationId: 'wh:stock',
    inventoryLocationId: 'inventory',
    countedQuantity: '6',
    productUomId: 'unit',
  })
  // The form only opens a count for independent approval (#2014): the shelf keeps its five.
  const requested = (await call<Row[]>('stock.listCountSessions')).value
  assert.deepEqual(
    requested.map((session) => session.state),
    ['counting'],
  )
  const shelf = (await call<Row[]>('stock.listQuants', { productId: 'p1', locationId: 'wh:stock' })).value[0]!
  assert.equal(shelf.quantity, '5')
  // The rest of this flow starts from the counted six, applied directly as the opening stock was.
  assert.equal(
    (
      await call<Row>('stock.adjustInventory', {
        id: 'adjust:2',
        productId: 'p1',
        locationId: 'wh:stock',
        inventoryLocationId: 'inventory',
        countedQuantity: '6',
        productUomId: 'unit',
      })
    ).value.ok,
    true,
  )

  const transfersPage = await e2e.client.get('/admin/stock/transfers?lang=vi', {
    headers: { accept: 'text/html' },
  })
  const transfersHtml = await transfersPage.text()
  assert.match(transfersHtml, /data-ui="list-page"/)
  assert.match(transfersHtml, /href="\/admin\/stock\/transfers\/new\?lang=vi"/)
  assert.match(transfersHtml, /Phiếu chuyển kho/)
  assert.match(transfersHtml, />Từ</)
  assert.match(transfersHtml, />Đến</)
  assert.match(transfersHtml, /Loại hoạt động/)
  assert.match(transfersHtml, /Tồn kho/)
  assert.doesNotMatch(transfersHtml, /id="transfer-create-form"|data-scope="transfer-create"/)
  assert.doesNotMatch(transfersHtml, /data-island="mail\.chatter"/)

  // Creating a transfer opens its page, which the record runtime renders.
  const transferCreatePage = await e2e.client.get('/admin/stock/transfers/new?lang=vi', {
    headers: { accept: 'text/html' },
  })
  const transferCreateHtml = await transferCreatePage.text()
  assert.equal(transferCreatePage.status, 200)
  assert.match(transferCreateHtml, /data-ui="record-page"/)
  assert.match(transferCreateHtml, /data-island="stock\.transfer-page"/)
  assert.match(transferCreateHtml, /Tạo phiếu chuyển kho/)
  assert.doesNotMatch(transferCreateHtml, /data-island="mail\.chatter"/)

  // A partial completion with the domain contract `ask` backorder choice, as the page sends it.
  await call('stock.createPicking', {
    id: 'ui-pick',
    name: 'WH/OUT/UI',
    pickingTypeId: 'wh:outgoing',
  })
  await call('stock.addMove', {
    id: 'ui-move',
    name: 'Áo thun UI',
    pickingId: 'ui-pick',
    productId: 'p1',
    productUomId: 'unit',
    productUomQty: '3',
  })
  await call('stock.confirmPicking', { id: 'ui-pick' })
  await call('stock.assignPicking', { id: 'ui-pick' })
  const uiPicking = (await call<Row>('stock.getPicking', { id: 'ui-pick' })).value
  const uiLine = ((uiPicking.moves as Row[])[0]!.lines as Row[])[0]!
  const uiPage = await e2e.client.get('/admin/stock/transfers/ui-pick?lang=vi', {
    headers: { accept: 'text/html' },
  })
  const uiHtml = await uiPage.text()
  assert.match(uiHtml, /data-island="stock\.transfer-page"/)
  assert.match(uiHtml, /WH\/OUT\/UI/)
  const uiContext = await e2e.client.get('/admin/stock/transfer/ui-pick/context?lang=vi', {
    headers: { accept: 'application/json' },
  })
  const { data: uiData } = (await uiContext.json()) as {
    data: { choices: { products: Row[] }; collaboration: Row[] }
  }
  assert.ok(uiData.choices.products.some((row) => row.id === 'p1' && row.name === 'Áo thun · AO'))
  assert.deepEqual(
    uiData.collaboration.map((entry) => entry.island),
    ['mail.chatter', 'activity.record'],
  )
  await call('stock.saveMoveLine', { id: uiLine.id, moveId: 'ui-move', quantity: '2', picked: true })
  await call('stock.validatePicking', { id: 'ui-pick', backorder: 'create' })
  const uiDone = (await call<Row>('stock.getPicking', { id: 'ui-pick' })).value
  assert.equal(uiDone.state, 'done')
  assert.equal(
    (await call<Row[]>('stock.listPickings', {})).value.filter((row) => row.backorderId === 'ui-pick').length,
    1,
  )
  const localizedDonePage = await e2e.client.get('/admin/stock/transfers/ui-pick?lang=vi', {
    headers: { accept: 'text/html' },
  })
  const localizedDoneHtml = await localizedDonePage.text()
  assert.match(localizedDoneHtml, /<html lang="vi">/)
  // A raw message key would show as text; the module's stylesheet asset path
  // (`/_ket/asset/stock_backend.style-0/...`) is a URL, not a key.
  assert.doesNotMatch(localizedDoneHtml.replace(/\b(href|src)="[^"]*"/g, ''), /stock_backend\./)

  await call('stock.saveWarehouse', {
    id: 'wh-config',
    name: 'Kho cấu hình',
    code: 'WHC',
    receptionSteps: 'three_steps',
    deliverySteps: 'pick_pack_ship',
  })
  const operationTypesPage = await e2e.client.get('/admin/stock/picking-types?lang=vi', {
    headers: { accept: 'text/html' },
  })
  const operationTypesHtml = await operationTypesPage.text()
  assert.match(operationTypesHtml, /data-ui="list-page"/)
  assert.doesNotMatch(operationTypesHtml, /id="picking-type-create-form"/)
  assert.match(
    operationTypesHtml,
    /href="\/admin\/stock\/picking-types\?lang=vi&amp;record=stock\.pickingType%3Anew"/,
  )
  assert.match(operationTypesHtml, /Kiểm tra chất lượng/)
  assert.match(operationTypesHtml, /Nhập kho nội bộ/)
  assert.match(operationTypesHtml, /Lấy hàng/)
  assert.match(operationTypesHtml, /Đóng gói/)
  assert.doesNotMatch(operationTypesHtml, /Quality Control|Store|Pick|Pack/)
  assert.match(operationTypesHtml, /Kho cấu hình \/ Tồn kho/)
  assert.doesNotMatch(operationTypesHtml, /data-island="mail\.chatter"/)
  const operationTypeCreatePage = await e2e.client.get('/admin/stock/picking-types/new?lang=vi', {
    headers: { accept: 'text/html' },
  })
  const operationTypeCreateHtml = await operationTypeCreatePage.text()
  assert.match(operationTypeCreateHtml, /data-ui="modal-layer" data-route-modal="true"/)
  assert.match(operationTypeCreateHtml, /id="picking-type-create-form"/)
  assert.match(operationTypeCreateHtml, /data-scope="picking-type-create"/)
  assert.match(operationTypeCreateHtml, /Kho cấu hình \/ Tồn kho/)
  assert.match(operationTypeCreateHtml, /Hỏi khi hoàn tất/)
  assert.doesNotMatch(operationTypeCreateHtml, /data-island="mail\.chatter"/)
  await e2e.client.form<string>('/admin/stock/picking-types/new?lang=vi', {
    name: 'Điều chuyển HTTP',
    code: 'internal',
    warehouseId: 'wh-config',
    defaultLocationSrcId: 'wh-config:stock',
    defaultLocationDestId: 'wh-config:output',
    createBackorder: 'ask',
  })
  assert.equal(
    (await call<Row[]>('stock.listPickingTypes', {})).value.some((row) => row.name === 'Điều chuyển HTTP'),
    true,
  )

  const routesPage = await e2e.client.get('/admin/stock/routes?lang=vi', {
    headers: { accept: 'text/html' },
  })
  const routesHtml = await routesPage.text()
  assert.equal(routesPage.status, 200)
  assert.match(routesHtml, /data-ui="list-page"/)
  assert.doesNotMatch(routesHtml, /id="stock-route-create-form"/)
  assert.match(routesHtml, /record=stock.route%3Anew/)
  assert.match(routesHtml, /Kho chính: Nhận hàng trực tiếp/)
  assert.doesNotMatch(routesHtml, /one_step|ship_only/)
  assert.match(routesHtml, />Quy tắc</)
  assert.doesNotMatch(routesHtml, /data-island="mail\.chatter"/)

  const routeCreatePage = await e2e.client.get('/admin/stock/routes/new?lang=vi', {
    headers: { accept: 'text/html' },
  })
  const routeCreateHtml = await routeCreatePage.text()
  assert.match(routeCreateHtml, /data-ui="modal-layer" data-route-modal="true"/)
  assert.match(routeCreateHtml, /id="stock-route-create-form"/)
  assert.match(routeCreateHtml, /data-scope="stock-route-create"/)
  assert.doesNotMatch(routeCreateHtml, /data-island="mail\.chatter"/)

  const createdRoutePage = await e2e.client.form<string>('/admin/stock/routes/new?lang=vi', {
    name: 'Tuyến HTTP hai bước',
    sequence: '15',
  })
  assert.match(createdRoutePage, /data-ui="form-page"/)
  assert.match(createdRoutePage, /id="stock-route-detail-form"/)
  assert.match(createdRoutePage, /data-scope="stock-route"/)
  assert.match(createdRoutePage, /id="stock-route-rule-form"/)
  assert.match(createdRoutePage, /data-scope="stock-route-rule"/)
  assert.match(createdRoutePage, /Chưa có quy tắc/)
  assert.doesNotMatch(createdRoutePage, /data-island="mail\.chatter"/)
  const createdRoute = (await call<Row[]>('stock.listRoutes', {})).value.find(
    (row) => row.name === 'Tuyến HTTP hai bước' && row.sequence === 15,
  )
  assert.ok(createdRoute)
  const routeDetailPath = `/admin/stock/routes/${String(createdRoute.id)}?lang=vi`

  const updatedRoutePage = await e2e.client.form<string>(routeDetailPath, {
    intent: 'route',
    name: 'Tuyến HTTP ưu tiên',
    sequence: '12',
  })
  assert.match(updatedRoutePage, /Tuyến HTTP ưu tiên/)
  const updatedRoute = (await call<Row[]>('stock.listRoutes', {})).value.find(
    (row) => row.id === createdRoute.id,
  )
  assert.equal(updatedRoute?.sequence, 12)
  const invalidRouteDetailPage = await e2e.client.form<string>(routeDetailPath, {
    intent: 'route',
    name: '',
    sequence: '12',
  })
  assert.match(invalidRouteDetailPage, /Dữ liệu chưa hợp lệ/)

  const routeWithRulePage = await e2e.client.form<string>(routeDetailPath, {
    intent: 'rule',
    name: 'Đẩy hàng ra khu xuất',
    action: 'push',
    sequence: '25',
    locationSrcId: 'wh:stock',
    locationDestId: 'wh:output',
    pickingTypeId: 'wh:outgoing',
    procureMethod: 'mts_else_mto',
  })
  assert.match(routeWithRulePage, /Đẩy hàng ra khu xuất/)
  assert.match(routeWithRulePage, /Đẩy hàng sang vị trí khác/)
  assert.match(routeWithRulePage, /Ưu tiên tồn kho, thiếu thì cung ứng/)
  assert.equal(
    (await call<Row[]>('stock.listRules', { routeId: createdRoute.id })).value.some(
      (row) => row.name === 'Đẩy hàng ra khu xuất' && row.sequence === 25,
    ),
    true,
  )
  assert.match(await (await e2e.client.get('/admin/stock/routes?lang=vi')).text(), /Tuyến HTTP ưu tiên/)

  const invalidRoutePage = await e2e.client.form<string>('/admin/stock/routes/new?lang=vi', {
    name: '',
    sequence: '10',
  })
  assert.match(invalidRoutePage, /Dữ liệu chưa hợp lệ/)

  const replenishmentPage = await e2e.client.get('/admin/stock/replenishment?lang=vi', {
    headers: { accept: 'text/html' },
  })
  const replenishmentHtml = await replenishmentPage.text()
  assert.match(replenishmentHtml, /data-ui="list-page"/)
  assert.doesNotMatch(replenishmentHtml, /id="replenishment-create-form"/)
  // P50: Create opens the rule's own page, not a record modal over the list.
  assert.match(replenishmentHtml, /href="\/admin\/stock\/replenishment\/new\?lang=vi"/)
  assert.doesNotMatch(replenishmentHtml, /record=stock.replenishment%3Anew/)
  assert.doesNotMatch(replenishmentHtml, /data-island="mail\.chatter"/)
  const replenishmentCreatePage = await e2e.client.get('/admin/stock/replenishment/new?lang=vi', {
    headers: { accept: 'text/html' },
  })
  const replenishmentCreateHtml = await replenishmentCreatePage.text()
  // The rule is a record page (P50): the server sends its island; the legacy form POST below still works.
  assert.match(replenishmentCreateHtml, /stock_backend:replenishment\.page|stock\.replenishment-page/)
  assert.doesNotMatch(replenishmentCreateHtml, /id="replenishment-create-form"|data-island="mail\.chatter"/)
  const replenishmentWithRule = await e2e.client.form<string>('/admin/stock/replenishment/new?lang=vi', {
    productId: 'p1',
    warehouseId: 'wh',
    locationId: 'wh:stock',
    trigger: 'manual',
    minQuantity: '7',
    maxQuantity: '12',
    replenishmentUomId: 'dozen',
    routeId: 'wh:receipt-route',
  })
  // The POST lands on the list; its rows load on the client, so read them where the island does.
  assert.match(replenishmentWithRule, /data-ui="list-page"/)
  const replenishmentRows = await e2e.client.post(
    '/admin/stock/replenishment/data?lang=vi',
    JSON.stringify({ href: '/admin/stock/replenishment?lang=vi', pageSize: 20 }),
    { headers: { 'content-type': 'application/json' } },
  )
  const replenishmentRule = ((await replenishmentRows.json()).value.rows as Row[]).find(
    (row) => row.product === 'Áo thun · AO',
  )
  assert.ok(replenishmentRule)
  assert.equal(replenishmentRule.toOrder, '1')
  assert.equal(replenishmentRule.replenishmentUom, 'Dozen')
  assert.equal(replenishmentRule.triggerLabel, 'Thủ công')

  // A lot holds stock only for a product tracked by lot (K27); the shirt is tracked by nothing.
  await call('product.saveTemplate', {
    id: 'serum-lots',
    name: 'Serum theo lô',
    type: 'goods',
    uomId: 'unit',
    listPrice: '200.00',
    defaultCode: 'SR-LOT',
  })
  await call('stock.configureProduct', { templateId: 'serum-lots', isStorable: true, tracking: 'lot' })
  await call('stock.createLot', {
    id: 'lot-list-http',
    productId: 'serum-lots:default',
    name: 'LOT/LIST/001',
    ref: 'LIST-REF',
  })
  await call('stock.adjustInventory', {
    id: 'lot-list-adjustment',
    productId: 'serum-lots:default',
    locationId: 'wh:stock',
    inventoryLocationId: 'inventory',
    countedQuantity: '3',
    lotId: 'lot-list-http',
    productUomId: 'unit',
  })
  const lotsPage = await e2e.client.get('/admin/stock/lots?lang=vi', {
    headers: { accept: 'text/html' },
  })
  const lotsHtml = await lotsPage.text()
  assert.equal(lotsPage.status, 200)
  assert.match(lotsHtml, /data-ui="list-page"/)
  assert.match(lotsHtml, /record=stock.lot%3Anew/)
  assert.match(lotsHtml, /LOT\/LIST\/001/)
  assert.match(lotsHtml, /record=stock.lot%3Alot-list-http/)
  assert.match(lotsHtml, />3</)
  assert.doesNotMatch(lotsHtml, /id="lot-create-form"|data-scope="lot-create"/)
  assert.doesNotMatch(lotsHtml, /Dịch vụ tư vấn|service-variant/)
  assert.doesNotMatch(lotsHtml, /data-island="mail\.chatter"/)

  const lotCreatePage = await e2e.client.get('/admin/stock/lots/new?lang=vi', {
    headers: { accept: 'text/html' },
  })
  const lotCreateHtml = await lotCreatePage.text()
  // The create page is the lots list opening the lot record modal (`stock.lot`), not a page of its own.
  assert.equal(lotCreatePage.status, 200)
  assert.match(lotCreatePage.url, /\/admin\/stock\/lots\?.*record=stock\.lot%3Anew/)
  assert.match(lotCreateHtml, /data-ui="list-page"/)
  assert.doesNotMatch(lotCreateHtml, /Dịch vụ tư vấn|service-variant/)
  assert.doesNotMatch(lotCreateHtml, /data-island="mail\.chatter"/)

  await e2e.client.form<string>('/admin/stock/lots/new?lang=vi', {
    productId: 'p1',
    name: 'LOT/LIST/FORM',
    ref: 'FORM-REF',
    note: 'Được tạo từ form riêng.',
  })
  assert.equal(
    (await call<Row[]>('stock.listLots', {})).value.some((row) => row.name === 'LOT/LIST/FORM'),
    true,
  )

  const invalidLotPage = await e2e.client.form<string>('/admin/stock/lots/new?lang=vi', {
    productId: 'missing-product',
    name: 'LOT/INVALID',
  })
  assert.match(invalidLotPage, /Dữ liệu chưa hợp lệ/)

  const missingLotUpdate = await e2e.client.post(
    '/admin/stock/lots/missing-lot?lang=vi',
    new URLSearchParams({ productId: 'p1', name: 'Không được tạo' }),
    { headers: { accept: 'text/html' } },
  )
  assert.equal(missingLotUpdate.status, 404)
  assert.equal(
    (await call<Row[]>('stock.listLots', {})).value.some((row) => row.id === 'missing-lot'),
    false,
  )

  await call('stock.createLot', {
    id: 'lot-http',
    productId: 'serum-lots:default',
    name: 'LOT/HTTP/001',
    ref: 'HTTP-REF',
  })
  const lotPage = await e2e.client.get('/admin/stock/lots/lot-http?lang=vi', {
    headers: { accept: 'text/html' },
  })
  const lotHtml = await lotPage.text()
  // A lot opens as a record page (K27), its island saving through the lot functions, with the
  // conversation and activities beside it.
  assert.match(lotHtml, /data-island="stock\.lot-page"/)
  assert.match(lotHtml, /data-ui="record-page"/)
  assert.match(lotHtml, /data-island="mail\.chatter"/)
  assert.match(lotHtml, /data-island="activity\.record"/)
  await e2e.client.form<string>('/admin/stock/lots/lot-http?lang=vi', {
    productId: 'serum-lots:default',
    name: 'LOT/HTTP/001',
    ref: 'HTTP-REF-UPDATED',
    note: 'Cập nhật qua HTTP.',
  })
  assert.equal(
    String((await call<Row[]>('stock.listLots', {})).value.find((row) => row.id === 'lot-http')?.ref),
    'HTTP-REF-UPDATED',
  )
  await call('stock.saveLot', {
    id: 'lot-http',
    productId: 'serum-lots:default',
    name: 'LOT/HTTP/001',
    ref: 'HTTP-REF-UPDATED',
    note: 'Lô đã lưu trữ.',
    active: false,
  })
  const archivedLotPage = await e2e.client.get('/admin/stock/lots/lot-http?lang=vi', {
    headers: { accept: 'text/html' },
  })
  const archivedLotHtml = await archivedLotPage.text()
  // The archived lot still opens; its state is read by the island and checked through listLots below.
  assert.match(archivedLotHtml, /data-island="stock\.lot-page"/)
  assert.match(archivedLotHtml, /data-island="mail\.chatter"/)
  await e2e.client.form<string>('/admin/stock/lots/lot-http?lang=vi', {
    productId: 'serum-lots:default',
    name: 'LOT/HTTP/001',
    ref: 'HTTP-REF-ARCHIVED',
    note: 'Cập nhật nhưng vẫn lưu trữ.',
  })
  const archivedLot = (await call<Row[]>('stock.listLots', {})).value.find((row) => row.id === 'lot-http')
  assert.equal(archivedLot?.active, false)
  assert.equal(archivedLot?.ref, 'HTTP-REF-ARCHIVED')

  await call('product.saveVariant', {
    id: 'p2',
    templateId: 'tpl',
    defaultCode: 'AO-ALT',
    combinationKey: 'alternate',
  })
  await call('stock.adjustInventory', {
    id: 'lot-guard-adjustment',
    productId: 'serum-lots:default',
    locationId: 'wh:stock',
    inventoryLocationId: 'inventory',
    countedQuantity: '1',
    lotId: 'lot-http',
    productUomId: 'unit',
  })
  assert.equal(
    (
      await call<Row>('stock.saveLot', {
        id: 'lot-http',
        productId: 'p2',
        name: 'LOT/HTTP/001',
      })
    ).value.ok,
    false,
  )

  // The forecast is a list of products; stock-forecast-http.test.ts covers its rows and each product's detail.
  const forecastHtml = await (
    await e2e.client.get('/admin/stock/forecast?lang=vi', { headers: { accept: 'text/html' } })
  ).text()
  assert.match(forecastHtml, /data-ui="list-page"/)
  assert.doesNotMatch(forecastHtml, /data-island="mail\.chatter"/)

  for (const path of ['/admin/stock/inventory', '/admin/stock/transfers/pick1', '/admin/stock/forecast']) {
    const page = await e2e.client.get(path, { headers: { accept: 'text/html' } })
    assert.equal(page.status, 200, path)
    assert.doesNotMatch(await page.text(), /data-state="error"/, path)
  }
})

test('product-stock-e2e: serial reservation keeps one unit on each move line', async (t) => {
  const { e2e, call } = await bootSuite(t)
  await seedProduct(call)
  await call('stock.configureProduct', { templateId: 'tpl', isStorable: true, tracking: 'serial' })
  await call('stock.saveWarehouse', { id: 'wh', name: 'Kho chính', code: 'WH' })
  await call('stock.saveLocation', { id: 'inventory', name: 'Inventory', usage: 'inventory' })
  for (const serial of ['s1', 's2']) {
    await call('stock.createLot', { id: serial, productId: 'p1', name: serial.toUpperCase() })
    const adjustment = (
      await call<Row>('stock.adjustInventory', {
        id: `adjust:${serial}`,
        productId: 'p1',
        locationId: 'wh:stock',
        inventoryLocationId: 'inventory',
        countedQuantity: '1',
        lotId: serial,
        productUomId: 'unit',
      })
    ).value
    assert.equal(adjustment.ok, true)
  }

  await call('stock.createPicking', {
    id: 'serial-pick',
    name: 'WH/OUT/SERIAL',
    pickingTypeId: 'wh:outgoing',
  })
  await call('stock.addMove', {
    id: 'serial-move',
    name: 'Serial delivery',
    pickingId: 'serial-pick',
    productId: 'p1',
    productUomId: 'unit',
    productUomQty: '2',
  })
  await call('stock.confirmPicking', { id: 'serial-pick' })
  assert.equal((await call<Row>('stock.reserveMove', { id: 'serial-move' })).value.reserved, '2')
  const picking = (await call<Row>('stock.getPicking', { id: 'serial-pick' })).value
  const lines = (picking.moves as Row[])[0]!.lines as Row[]
  assert.deepEqual(lines.map((line) => [line.lotId, line.quantity]).sort(), [
    ['s1', '1'],
    ['s2', '1'],
  ])
  await call('stock.completePicking', { id: 'serial-pick' })
  const quants = (await call<Row[]>('stock.listQuants', { productId: 'p1', locationId: 'wh:stock' })).value
  assert.ok(quants.every((quant) => Number(quant.quantity) === 0 && Number(quant.reservedQuantity) === 0))

  for (const path of [
    '/admin/stock/lots',
    '/admin/stock/locations',
    '/admin/stock/picking-types',
    '/admin/stock/routes',
  ]) {
    const page = await e2e.client.get(path, { headers: { accept: 'text/html' } })
    assert.equal(page.status, 200, path)
  }
})

test('product-stock-e2e: forecast, routes and replenishment remain warehouse-local', async (t) => {
  const { e2e, call } = await bootSuite(t)
  await seedProduct(call)
  await call('stock.configureProduct', { templateId: 'tpl', isStorable: true, tracking: 'none' })
  await call('stock.saveWarehouse', { id: 'wh-a', name: 'Kho A', code: 'WHA' })
  await call('stock.saveWarehouse', { id: 'wh-b', name: 'Kho B', code: 'WHB' })
  await call('stock.saveLocation', { id: 'inventory', name: 'Inventory', usage: 'inventory' })
  for (const [warehouse, quantity] of [
    ['wh-a', '9'],
    ['wh-b', '3'],
  ]) {
    const adjusted = (
      await call<Row>('stock.adjustInventory', {
        id: `adjust:${warehouse}`,
        productId: 'p1',
        locationId: `${warehouse}:stock`,
        inventoryLocationId: 'inventory',
        countedQuantity: quantity,
        productUomId: 'unit',
      })
    ).value
    assert.equal(adjusted.ok, true)
    assert.equal(adjusted.difference, quantity)
  }

  const quants = (await call<Row[]>('stock.listQuants', { productId: 'p1' })).value
  assert.deepEqual(
    quants
      .filter((row) => row.locationId === 'wh-a:stock' || row.locationId === 'wh-b:stock')
      .map((row) => [row.locationId, row.quantity]),
    [
      ['wh-a:stock', '9'],
      ['wh-b:stock', '3'],
    ],
  )
  assert.equal(
    quants.reduce((sum, row) => sum + Number(row.quantity), 0),
    0,
  )
  const warehouseALocations = (await call<Row[]>('stock.listLocations', { warehouseId: 'wh-a' })).value
  assert.ok(warehouseALocations.some((row) => row.id === 'wh-a:stock'))
  assert.ok(warehouseALocations.every((row) => row.warehouseId === 'wh-a'))
  assert.equal(
    (await call<Row>('stock.forecast', { productId: 'p1', locationId: 'wh-a:stock' })).value.forecast,
    '9',
  )

  assert.equal(
    (await call<Row>('stock.forecast', { productId: 'p1', warehouseId: 'wh-a' })).value.forecast,
    '9',
  )
  assert.equal(
    (await call<Row>('stock.forecast', { productId: 'p1', warehouseId: 'wh-b' })).value.forecast,
    '3',
  )

  await call('stock.saveRoute', { id: 'route-b', name: 'Supply B' })
  await call('stock.saveRule', {
    id: 'a-to-b',
    name: 'A to B',
    routeId: 'route-b',
    action: 'pull',
    locationSrcId: 'wh-a:stock',
    locationDestId: 'wh-b:stock',
    pickingTypeId: 'wh-b:internal',
    procureMethod: 'make_to_stock',
  })
  await call('stock.assignWarehouseRoute', { warehouseId: 'wh-b', routeId: 'route-b' })
  const procurement = (
    await call<Row>('stock.procure', {
      moveId: 'supply-b',
      productId: 'p1',
      productUomId: 'unit',
      quantity: '2',
      locationId: 'wh-b:stock',
    })
  ).value
  assert.deepEqual(procurement.moveIds, ['supply-b'])

  await call('stock.saveOrderpoint', {
    id: 'op-b',
    productId: 'p1',
    warehouseId: 'wh-b',
    locationId: 'wh-b:stock',
    trigger: 'auto',
    minQuantity: '6',
    maxQuantity: '10',
    replenishmentUomId: 'unit',
    routeId: 'route-b',
  })
  const replenishment = (await call<Row>('stock.runOrderpoint', { id: 'op-b', moveId: 'replenish:b' })).value
  assert.equal(replenishment.ok, true)
  assert.equal(replenishment.quantity, '5')

  for (const path of ['/admin/stock/warehouses', '/admin/stock/replenishment']) {
    const page = await e2e.client.get(path, { headers: { accept: 'text/html' } })
    assert.equal(page.status, 200, path)
    const html = await page.text()
    assert.match(html, path.endsWith('warehouses') ? /Kho A/ : /Bổ sung hàng/)
  }
})

test('inventory count preview does not mutate and stale confirmation is refused', async (t) => {
  const { e2e, call } = await bootSuite(t)
  await seedProduct(call)
  await call('stock.configureProduct', { templateId: 'tpl', isStorable: true, tracking: 'none' })
  await call('stock.saveWarehouse', { id: 'wh', name: 'Warehouse', code: 'WH' })
  await call('stock.saveLocation', { id: 'inventory', name: 'Adjustment', usage: 'inventory' })
  const preview = (
    await call<Row>('stock.previewInventoryCount', {
      productId: 'p1',
      locationId: 'wh:stock',
      countedQuantity: '10',
    })
  ).value
  assert.equal(preview.ok, true, JSON.stringify(preview))
  assert.equal(preview.difference, '10')
  assert.deepEqual((await call<Row[]>('stock.listQuants', { productId: 'p1' })).value, [])
  assert.equal(
    (
      await call<Row>('stock.adjustInventory', {
        id: 'count-one',
        ...(preview.input as Row),
        inventoryLocationId: 'inventory',
      })
    ).value.ok,
    true,
  )
  const before = (await call<Row[]>('stock.listQuants', { productId: 'p1' })).value
  const stale = (
    await call<Row>('stock.adjustInventory', {
      id: 'count-stale',
      ...(preview.input as Row),
      inventoryLocationId: 'inventory',
    })
  ).value
  assert.equal(stale.ok, false)
  assert.deepEqual((await call<Row[]>('stock.listQuants', { productId: 'p1' })).value, before)
  const context = await e2e.client.get(
    `/admin/stock/count/${before.find((row) => row.locationId === 'wh:stock')!.id}/context?lang=vi`,
  )
  assert.equal(context.status, 200)
  const data = (await context.json()) as { data: { record: Row; save: boolean } }
  assert.equal(data.data.record.quantity, '10')
  assert.equal(data.data.save, true)
})
