import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderToString } from '@ketvietlab/ketjs-view'
import { faifoGridOptions } from '#faifo-design/interactions/faifo-grid/index.js'
import { createGridModel } from '#faifo-design/interactions/faifo-grid/model.js'
import { resolveColumn } from '#faifo-design/interactions/faifo-grid/columns.js'
import { catalogueDraftInput } from '../packages/ketsuite/src/modules/sale_backend/screens/order/lines.tsx'
import type { SaleOrderModalData } from '../packages/ketsuite/src/modules/sale_backend/screens/order/page.tsx'
import type { RecordContext } from '../packages/ketsuite/src/ui/client/record-runtime.tsx'
import { createSaleCatalogueBundle } from '../packages/ketsuite/src/ui/client/sale-catalogue-view.tsx'
import { catalogueMessages } from '../packages/ketsuite/src/modules/sale_backend/screens/catalogue/words.ts'

test('D27 constant write sets distinguish manual price, automatic selection and inverse margin', () => {
  const row = { id: 'line', product: 'a', quantity: 2, price: '100', cost: '60', automatic: true }
  const options = faifoGridOptions({
    label: 'Lines',
    rows: [row],
    draftFlags: ['automatic'],
    columns: [
      { key: 'product', label: 'Product', type: 'text', editable: true, writeSets: { automatic: true } },
      { key: 'price', label: 'Price', type: 'text', editable: true, writeSets: { automatic: false } },
      {
        key: 'margin',
        label: 'Margin',
        type: 'money',
        editable: true,
        writeSets: { automatic: false },
        compute: {
          multiply: ['quantity', 'price'],
          less: ['quantity', 'cost'],
          solve: { field: 'price', digits: 0 },
        },
      },
    ],
  })
  const grid = createGridModel({
    columns: options.columns.map((column) =>
      resolveColumn(column, { locale: 'en', currency: 'VND', yes: 'Yes', no: 'No' }),
    ),
    rows: [row],
    draftFlags: options.draftFlags,
    createRow: null,
    rowId: (row) => String(row.id),
    rowEditable: () => true,
    rowRemovable: () => true,
    readOnly: false,
    messages: { required: '', belowMin: '', aboveMax: '', conflict: '', removedElsewhere: '' },
  })
  grid.edit([{ id: 'line', key: 'margin', value: 100 }], 'edit')
  assert.equal(grid.entry('line')!.row.price, '110')
  assert.equal(grid.entry('line')!.row.automatic, false)
  grid.undo()
  assert.equal(grid.entry('line')!.row.automatic, true)
  grid.edit([{ id: 'line', key: 'price', value: '80' }], 'edit')
  assert.equal(grid.entry('line')!.row.automatic, false)
  grid.edit([{ id: 'line', key: 'product', value: 'b' }], 'edit')
  assert.equal(grid.entry('line')!.row.automatic, true)
  grid.restoreDraft(
    {
      added: [],
      updated: [{ id: 'line', values: { product: 'b', price: '80', automatic: true, cost: '999' } }],
      removed: [],
      order: null,
    },
    { add: true, remove: true, order: true },
  )
  assert.equal(grid.entry('line')!.row.automatic, true)
  assert.equal(grid.entry('line')!.row.cost, '60')
  grid.edit([{ id: 'line', key: 'margin', value: Number.NaN }], 'edit')
  assert.equal(grid.entry('line')!.row.automatic, true)
  grid.setReadOnly(true)
  grid.restore([{ id: 'line', values: { automatic: false } }])
  assert.equal(grid.entry('line')!.row.automatic, true)
})

test('D27 catalogue navigation reads captured parent drafts and preserves unchanged delivery dates', () => {
  const changes = {
    added: [],
    updated: [{ id: 'line', values: { productUomQty: 3 } }],
    removed: [],
    order: null,
  }
  const c = {
    id: 'order',
    data: {
      permissions: { applyLineGrid: true },
      record: {
        revision: 4,
        state: 'draft',
        commitmentDay: '2026-10-25',
        commitmentDate: '2026-10-24T17:00:00Z',
        shippingPolicy: 'direct',
        invoices: [],
      },
    },
    draft: (_name: string, fallback: string) => fallback,
    recordDraft: (name: string, fallback: string) =>
      name === 'lines' ? JSON.stringify(changes) : name === 'shippingPolicy' ? 'one' : fallback,
  } as unknown as RecordContext<SaleOrderModalData>
  assert.deepEqual(catalogueDraftInput(c), {
    id: 'order',
    expectedRevision: 4,
    changes,
    shippingPolicy: 'one',
  })
})

const catalogueProps = {
  key: 'catalogue:order:',
  id: 'order',
  query: { valueIds: [], page: 1 },
  canEdit: true,
  labels: catalogueMessages.en,
  lang: 'en',
  action: '/admin/sales/catalogue/order',
  scope: {},
}
const answer = (rows: Record<string, unknown>[]) => ({
  ok: true,
  order: { state: 'draft', revision: 1 },
  rows,
  total: rows.length,
  page: 1,
  pageSize: 24,
  categories: [{ id: 'cat', name: 'Drinks', count: 1234 }],
  attributes: [],
})
const coffee = {
  id: 'sku',
  name: 'Coffee',
  code: 'CF',
  price: '10',
  currency: 'VND',
  unit: 'Each',
  quantity: '0',
}
const read = (data: ReturnType<typeof answer>) => async () => ({ phase: 'ready' as const, data })

test('D27 catalogue pages carry no row: the islands render a loading frame until they read', () => {
  const bundle = createSaleCatalogueBundle(catalogueProps, read(answer([coffee])))
  const grid = renderToString(bundle.results.view!())
  assert.match(grid, /aria-busy="true"/)
  assert.doesNotMatch(grid, /Coffee|data-sku=|name="quantity"/)
  assert.doesNotMatch(renderToString(bundle.footer.view!()), /products/)
})

test('D27 catalogue islands read the answer, then show accessible quantities only for editable orders and an honest empty state', async () => {
  const bundle = createSaleCatalogueBundle(catalogueProps, read(answer([coffee])))
  await bundle.model.load()
  const html = renderToString(bundle.results.view!())
  assert.match(html, /Increase quantity · Coffee/)
  assert.match(html, /data-sku="sku"/)
  assert.match(html, /name="quantity"/)
  assert.match(renderToString(bundle.controls.view!()), /Drinks \(1,234\)/)
  assert.match(renderToString(bundle.footer.view!()), /1 products/)
  const readOnly = createSaleCatalogueBundle({ ...catalogueProps, canEdit: false }, read(answer([coffee])))
  await readOnly.model.load()
  const readOnlyHtml = renderToString(readOnly.results.view!())
  assert.doesNotMatch(readOnlyHtml, /data-sku=/)
  assert.match(readOnlyHtml, /read-only catalogue/)
  const empty = createSaleCatalogueBundle(catalogueProps, read(answer([])))
  await empty.model.load()
  assert.match(renderToString(empty.results.view!()), /No matching products/)
})

test('D27 catalogue islands say when the read is refused or fails', async () => {
  const denied = createSaleCatalogueBundle(catalogueProps, async () => ({ phase: 'denied' }))
  await denied.model.load()
  assert.match(renderToString(denied.results.view!()), /denied/)
  const failed = createSaleCatalogueBundle(catalogueProps, async () => ({ phase: 'failed' }))
  await failed.model.load()
  assert.match(renderToString(failed.results.view!()), /sale-catalogue-retry/)
})

test('D27 two catalogues with different keys share no model and leave nothing behind', async () => {
  const one = createSaleCatalogueBundle({ ...catalogueProps, key: 'one' }, read(answer([coffee])))
  const two = createSaleCatalogueBundle({ ...catalogueProps, key: 'two' }, read(answer([])))
  await one.model.load()
  assert.notEqual(one.model, two.model)
  assert.equal(two.model.data(), null)
  const again = createSaleCatalogueBundle({ ...catalogueProps, key: 'one' }, read(answer([])))
  assert.equal(again.model.data(), null)
  assert.notEqual(again.model, one.model)
})

test('D27 a read that returns after the filters moved on does not replace the newer page', async () => {
  const reads: string[] = []
  const bundle = createSaleCatalogueBundle(catalogueProps, async (query) => {
    reads.push(String(query.search))
    return { phase: 'ready', data: answer([{ ...coffee, name: String(query.search) }]) }
  })
  await bundle.model.load()
  const started = bundle.model.query()
  bundle.model.navigate({ ...started, search: 'tea' }, 'none')
  await bundle.model.load()
  assert.equal(bundle.model.show(started, answer([{ ...coffee, name: 'late' }])), false)
  await new Promise((done) => setTimeout(done, 0))
  assert.equal(bundle.model.data()?.rows[0]?.name, 'tea')
  assert.equal(reads.at(-1), 'tea')
  assert.equal(bundle.model.show(bundle.model.query(), answer([{ ...coffee, name: 'now' }])), true)
})

test('D27 user draft flags cannot overwrite row, tier or column locks', () => {
  const options = faifoGridOptions({
    label: 'Lines',
    rows: [],
    lockedField: 'locked',
    tiers: { key: 'price', by: 'quantity', steps: {}, lockedBy: 'tierLocked' },
    draftFlags: ['automatic', 'locked', 'tierLocked', 'costLocked'],
    columns: [{ key: 'price', label: 'Price', type: 'text', editable: true, lockedBy: 'costLocked' }],
  })
  assert.deepEqual(options.draftFlags, ['automatic'])
})
