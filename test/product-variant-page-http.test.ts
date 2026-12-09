// The variant page over real HTTP: what its context offers a viewer, and what one save of its
// General form writes. The page and its routes are product_backend/screens/variant.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Row } from '@ketvietlab/ketjs'
import { boot } from './fixtures/sale/commerce.ts'

const TEMPLATE = 'variant-http'
const VARIANT = `${TEMPLATE}:default`
const PAGE = `/admin/product/templates/${TEMPLATE}/variants/${encodeURIComponent(VARIANT)}`

const withVariant = async (t: Parameters<typeof boot>[0]) => {
  const r = await boot(t)
  await r.save('product.saveRecord', {
    id: TEMPLATE,
    defaultCode: 'VARIANT-HTTP',
    name: 'Variant over HTTP',
    type: 'goods',
    uomId: 'each',
  })
  return r
}

test('the variant context offers pictures only to who may see them, and only the commands they may run', async (t) => {
  const r = await withVariant(t)
  await r.fixture('storage.createAttachment', {
    id: 'variant-front',
    name: 'Front',
    resModel: 'product.Product',
    resId: VARIANT,
    resField: 'media',
    kind: 'url',
    url: 'https://cdn.example/front.png',
    mimetype: 'image/png',
    size: 0,
    public: false,
    createdAt: new Date().toISOString(),
  })
  await r.fixture('product_media.attachMedia', {
    id: 'm:variant-front',
    attachmentId: 'variant-front',
    productId: VARIANT,
  })

  const product = ['product.getVariant', 'product.getTemplate']
  const pictures = ['product_media.listMedia', 'product_media.getMediaAttachment']
  const as = async (id: string, permissions: readonly string[]) => {
    await r.fixture('user.saveRole', { id, name: id })
    await r.fixture('user.createUser', {
      id,
      login: id,
      password: 'test-password',
      name: id,
      defaultCompanyId: 'acme',
    })
    await r.fixture('user.grantCompany', { id: `${id}-company`, userId: id, companyId: 'acme' })
    await r.fixture('user.assignRole', { id: `${id}-role`, userId: id, roleId: id })
    for (const fnKey of permissions)
      await r.fixture('user.grantFunction', { id: `${id}:${fnKey}`, roleId: id, fnKey })
    const client = r.app.client.anonymous()
    await client.login({ login: id, password: 'test-password' })
    const response = await client.get(`${PAGE}/context?lang=vi`)
    assert.equal(response.status, 200, `${id}: ${await response.clone().text()}`)
    return ((await response.json()) as { data: Row }).data
  }

  // Without pictures the page still opens, with no Media tab to show.
  const reader = await as('variant-reader', product)
  assert.equal(reader.media, null)

  // Seeing pictures is not changing them: neither adding nor taking one off.
  const viewer = await as('variant-pictures', [...product, ...pictures])
  assert.deepEqual(viewer.media, {
    images: [{ mediaId: 'm:variant-front', attachmentId: 'variant-front', alt: 'Front', primary: true }],
    adds: false,
    removes: false,
    reorders: false,
  })

  // Adding takes both storing the file and attaching it; removing is its own grant.
  const adder = await as('variant-adder', [
    ...product,
    ...pictures,
    'storage.createAttachment',
    'product_media.attachMedia',
  ])
  assert.deepEqual([(adder.media as Row).adds, (adder.media as Row).removes], [true, false])
  assert.equal((adder.media as Row).reorders, false)
  // Either alone is not enough: the file has nowhere to go, or nothing to attach it.
  for (const [id, one] of [
    ['variant-store-only', 'storage.createAttachment'],
    ['variant-attach-only', 'product_media.attachMedia'],
  ] as const)
    assert.equal(((await as(id, [...product, ...pictures, one])).media as Row).adds, false, id)
  const remover = await as('variant-remover', [...product, ...pictures, 'product_media.removeMedia'])
  assert.deepEqual([(remover.media as Row).adds, (remover.media as Row).removes], [false, true])

  // The owner may do everything.
  const owner = (await (await r.app.client.get(`${PAGE}/context?lang=vi`)).json()) as { data: Row }
  assert.deepEqual([(owner.data.media as Row).adds, (owner.data.media as Row).removes], [true, true])
})

test('saving the variant form unchanged keeps its packaging barcodes and the template revision', async (t) => {
  const r = await withVariant(t)
  await r.save('uom.saveUnit', { id: 'box', name: 'Box of 12', relativeUomId: 'each', relativeFactor: '12' })
  await r.save('uom.saveUnit', {
    id: 'case',
    name: 'Case of 24',
    relativeUomId: 'each',
    relativeFactor: '24',
  })
  const post = async (body: Row) => {
    const response = await r.app.client.post(PAGE, JSON.stringify(body), {
      headers: { 'content-type': 'application/json' },
    })
    assert.equal(response.status, 200, await response.clone().text())
  }
  // The whole template row, its revision included: an unchanged form changes none of it.
  const revision = async () =>
    (await r.app.adapter!.all(`SELECT * FROM product_template WHERE id = '${TEMPLATE}'`))[0]
  const units = async () =>
    (await r.app.adapter!.all('SELECT * FROM product_product_uom ORDER BY id')) as Row[]

  // No unit, sent as the page sends it: nothing about the template changes.
  const before = await revision()
  await post({ defaultCode: 'VARIANT-HTTP', weight: '0', volume: '0', uomId: '', uomBarcode: '' })
  assert.deepEqual(await revision(), before)

  // Two packagings carry this variant's barcodes. The form shows the first as its unit and
  // posts it back as it is; the second must survive that save.
  for (const uomId of ['box', 'case']) await r.save('product.addTemplateUom', { templateId: TEMPLATE, uomId })
  await r.save('product.setPackagingBarcodes', {
    productId: VARIANT,
    barcodes: [
      { uomId: 'box', barcode: '036000291452' },
      { uomId: 'case', barcode: '4006381333931' },
    ],
  })
  const packaged = await units()
  assert.equal(packaged.length, 2)
  const shown = (
    (await (await r.app.client.get(`${PAGE}/context?lang=vi`)).json()) as { data: { record: Row } }
  ).data.record.uoms as Row[]
  await post({
    defaultCode: 'VARIANT-HTTP',
    weight: '0',
    volume: '0',
    uomId: String(shown[0]!.uomId),
    uomBarcode: String(shown[0]!.barcode ?? ''),
  })
  assert.deepEqual(await units(), packaged)

  // Choosing another unit is still a change, and it is written.
  await post({ defaultCode: 'VARIANT-HTTP', weight: '0', volume: '0', uomId: 'each', uomBarcode: '' })
  assert.ok((await units()).some((row) => (row.uomId ?? row.uom_id) === 'each'))
})
