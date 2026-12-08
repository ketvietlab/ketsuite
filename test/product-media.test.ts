import assert from 'node:assert/strict'
import { test } from 'node:test'
import { callFn, compose, migrateOne, renderToString, sqliteAdapter } from '@ketvietlab/ketjs'
import {
  company,
  mediaPanel,
  partner,
  product,
  productBackend,
  productMedia,
  storage,
  uom,
} from '@ketvietlab/ketsuite'
import { address } from '@ketvietlab/ketsuite'

test('product media: unavailable state performs no image request and cannot upload', () => {
  const html = renderToString(mediaPanel({ status: 'unavailable' }))
  assert.match(html, /data-ui="media" data-state="unavailable"/)
  assert.doesNotMatch(html, /<img/)
  assert.doesNotMatch(html, /src=/)
  assert.equal((html.match(/ disabled/g) ?? []).length, 1)
})

test('product media: ready gallery exposes native, storage-neutral actions', () => {
  const html = renderToString(
    mediaPanel({
      status: 'ready',
      uploadAction: '/products/t/media',
      images: [
        {
          id: 'm1',
          src: '/files/a1',
          alt: 'Front',
          primary: true,
          actions: { remove: '/products/t/media/m1/remove' },
        },
      ],
    }),
  )
  assert.match(html, /enctype="multipart\/form-data"/)
  assert.match(html, /data-ui="media-file-label"/)
  assert.match(html, /data-ui="media-file-input"/)
  assert.match(html, /src="\/files\/a1"/)
  assert.match(html, /action="\/products\/t\/media\/m1\/remove"/)
})

test('product media: metadata is ordered and primary is unique per target', async () => {
  const modules = [address, partner, company, storage, uom, product, productMedia]
  const manifest = compose(modules, { headless: true, companies: true })
  const adapter = sqliteAdapter()
  await adapter.open()
  await migrateOne(adapter, manifest)
  const scope = { company: 'acme', branches: null }
  const call = (name: string, args: Record<string, unknown>) =>
    callFn(name, args, { adapter, manifest, scope })
  try {
    await call('partner.savePartner', { id: 'party', kind: 'company', name: 'ACME' })
    await call('company.saveCompany', { id: 'acme', partnerId: 'party', currency: 'VND' })
    await call('uom.saveUnit', { id: 'unit', name: 'Unit', relativeFactor: '1' })
    await call('product.saveTemplate', { id: 'tpl', name: 'Shirt', type: 'goods', uomId: 'unit' })
    for (const [id, name] of [
      ['a1', 'Front'],
      ['a2', 'Back'],
    ]) {
      await call('storage.createAttachment', {
        id,
        name,
        resModel: 'product.Template',
        resId: 'tpl',
        resField: 'media',
        kind: 'url',
        url: `https://cdn.example/${id}.png`,
        mimetype: 'image/png',
        size: 0,
        public: false,
        createdAt: new Date().toISOString(),
      })
      await call('product_media.attachMedia', {
        id: `m:${id}`,
        attachmentId: id,
        templateId: 'tpl',
        sequence: id === 'a1' ? 10 : 20,
      })
    }
    await call('product_media.setPrimary', { id: 'm:a2' })
    await call('product_media.reorderMedia', { templateId: 'tpl', ids: ['m:a2', 'm:a1'] })
    const rows = (await call('product_media.listMedia', { templateId: 'tpl' })).value as Array<{
      id: string
      primary: boolean
    }>
    assert.deepEqual(
      rows.map((row) => [row.id, row.primary]),
      [
        ['m:a2', true],
        ['m:a1', false],
      ],
    )

    // Moving another picture to the front makes it the cover: the pages list the primary first,
    // so a primary left on the old cover would put it back in front.
    await call('product_media.reorderMedia', { templateId: 'tpl', ids: ['m:a1', 'm:a2'] })
    const moved = (await call('product_media.listMedia', { templateId: 'tpl' })).value as Array<{
      id: string
      primary: boolean
    }>
    assert.deepEqual(
      moved.map((row) => [row.id, row.primary]),
      [
        ['m:a1', true],
        ['m:a2', false],
      ],
    )

    // The product image route serves a file only while an image of a product links it.
    await call('storage.createAttachment', {
      id: 'loose',
      name: 'Contract',
      kind: 'url',
      url: 'https://cdn.example/contract.pdf',
      mimetype: 'application/pdf',
      size: 0,
      public: false,
      createdAt: new Date().toISOString(),
    })
    const linked = (await call('product_media.getMediaAttachment', { attachmentId: 'a1' })).value as {
      attachment: { id: string; name: string } | null
    }
    assert.deepEqual([linked.attachment?.id, linked.attachment?.name], ['a1', 'Front'])
    assert.deepEqual((await call('product_media.getMediaAttachment', { attachmentId: 'loose' })).value, {
      attachment: null,
    })
  } finally {
    await adapter.close()
  }
})

test('product media: backend retains named integration joints and Product stays headless', async () => {
  const backend = (await import('@ketvietlab/ketsuite/backend')).default
  const manifest = compose(
    [address, partner, company, storage, uom, product, productMedia, backend, productBackend],
    { companies: true },
  )
  assert.deepEqual(manifest.joints['product_backend:template.media']!.props, { templateId: 'id' })
  assert.deepEqual(manifest.joints['product_backend:variant.media']!.props, { productId: 'id' })
  assert.equal('product.Media' in manifest.models, false)
  assert.ok(manifest.models['product_media.Media'])
})

test('product media: re-attaching the same image keeps it primary', async () => {
  const modules = [address, partner, company, storage, uom, product, productMedia]
  const manifest = compose(modules, { headless: true, companies: true })
  const adapter = sqliteAdapter()
  await adapter.open()
  await migrateOne(adapter, manifest)
  const scope = { company: 'acme', branches: null }
  const call = (name: string, args: Record<string, unknown>) =>
    callFn(name, args, { adapter, manifest, scope })
  try {
    await call('partner.savePartner', { id: 'party', kind: 'company', name: 'ACME' })
    await call('company.saveCompany', { id: 'acme', partnerId: 'party', currency: 'VND' })
    await call('uom.saveUnit', { id: 'unit', name: 'Unit', relativeFactor: '1' })
    await call('product.saveTemplate', { id: 'tpl', name: 'Shirt', type: 'goods', uomId: 'unit' })
    await call('storage.createAttachment', {
      id: 'a1',
      name: 'Front',
      resModel: 'product.Template',
      resId: 'tpl',
      resField: 'media',
      kind: 'url',
      url: 'https://cdn.example/a1.png',
      mimetype: 'image/png',
      size: 0,
      public: false,
      createdAt: new Date().toISOString(),
    })
    const attach = () =>
      call('product_media.attachMedia', { id: 'm:a1', attachmentId: 'a1', templateId: 'tpl' })
    // The first image of a target becomes its primary. The function is declared
    // idempotent, so replaying the same call has to leave that decision alone —
    // counting the row it is itself writing would demote the only primary there is.
    await attach()
    await attach()
    const rows = (await call('product_media.listMedia', { templateId: 'tpl' })).value as Array<{
      id: string
      primary: boolean
      sequence: number
    }>
    assert.deepEqual(
      rows.map((row) => [row.id, row.primary, row.sequence]),
      [['m:a1', true, 10]],
    )
  } finally {
    await adapter.close()
  }
})
