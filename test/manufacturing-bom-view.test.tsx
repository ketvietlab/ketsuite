import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderToString } from '@ketvietlab/ketjs-view'
import type { JSXChild } from '@ketvietlab/ketjs-view'
import type { RecordContext } from '../packages/ketsuite/src/ui/client/record-runtime.tsx'
import {
  bomDefinition,
  type BomData,
} from '../packages/ketsuite/src/modules/manufacturing_backend/record/bom-view.tsx'
import {
  byproductsGrid,
  linesGrid,
  operationsGrid,
} from '../packages/ketsuite/src/modules/manufacturing_backend/record/bom-grid.tsx'

// The BOM page (manufacturing_backend/record/bom-view.tsx) as the approved mock draws it: a strip
// under the title that leads back to the product and its variant, two titled cards of settings,
// FaifoGrids for its rows whether read or edited, and a rail with the BOM's facts and versions.

type Row = Record<string, unknown>

const data = (overrides: { can?: Partial<BomData['can']>; record?: Row } = {}): BomData => ({
  lang: 'vi',
  draftId: 'draft-id',
  record: {
    id: 'bom-2',
    familyId: 'bom-1',
    familyCode: 'BTP-01',
    state: 'draft',
    version: 2,
    productId: 'basket',
    productQty: '10',
    productUomId: 'kg',
    consumption: 'strict',
    lines: [{ id: 'bom-2:a', productId: 'apple', productQty: '2', productUomId: 'kg', lossPercent: '1' }],
    operations: [],
    byproducts: [],
    versions: [
      { id: 'bom-2', version: 2, state: 'draft', requestedBy: 'u-cook', approvedBy: null, approvedAt: null },
      {
        id: 'bom-1',
        version: 1,
        state: 'active',
        requestedBy: 'u-cook',
        approvedBy: 'u-chief',
        approvedAt: '2026-11-20T03:00:00.000Z',
      },
    ],
    ...overrides.record,
  },
  can: {
    save: true,
    submit: true,
    approve: false,
    reject: false,
    newVersion: false,
    archive: true,
    products: true,
    productPage: true,
    variantPage: true,
    ...overrides.can,
  },
  choices: {
    units: [{ id: 'kg', name: 'kg' }],
    workCenters: [],
    people: [
      { id: 'u-cook', name: 'Thợ nấu' },
      { id: 'u-chief', name: 'Bếp trưởng' },
    ],
    products: [
      {
        id: 'basket',
        templateId: 'basket-template',
        templateName: 'Giỏ trái cây',
        defaultCode: 'BASKET',
        displayName: 'Giỏ trái cây (Lớn)',
      },
      { id: 'apple', templateId: 'apple-template', templateName: 'Táo', displayName: 'Táo' },
    ],
  },
})

const contextOf = (value: BomData, creating = false): RecordContext<BomData> => ({
  kind: 'manufacturing.bom',
  id: creating ? 'new' : String(value.record.id),
  creating,
  tab: '',
  data: value,
  t: (key, params) => (params ? `${key}${JSON.stringify(params)}` : key),
  outcome: () => null,
  fieldError: () => null,
  draft: (_name, fallback = '') => fallback,
  draftChecked: (_name, _value, fallback = false) => fallback,
  busy: false,
  dialog: null,
  href: () => '',
  presentation: 'page',
  state: (_key, fallback = '') => fallback,
})

const html = (part: JSXChild | undefined) => (part == null ? '' : renderToString(part as never))
const text = (markup: string) => markup.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')
const productLinks = (markup: string) =>
  [...markup.matchAll(/href="(\/admin\/product\/[^"]*)"/g)].map(([, href]) => href!.replaceAll('&amp;', '&'))

test('the strip under the title names the product, variant, version and batch, and leads back to both pages', () => {
  const header = html(bomDefinition.header!(contextOf(data())))
  assert.match(header, /data-ui="description-list"[^>]*data-layout="strip"/)
  assert.deepEqual(productLinks(header), [
    '/admin/product/templates/basket-template?lang=vi',
    '/admin/product/templates/basket-template/variants/basket?lang=vi',
  ])
  // Leaving the page goes through the record runtime: it asks before dropping a draft and hands back a returnTo.
  assert.equal(header.match(/data-record-leave="" data-record-return=""/g)?.length, 2)
  // They read as links in the strip, not as buttons.
  assert.equal(header.match(/<a data-ui="link"/g)?.length, 2)
  const words = text(header)
  assert.match(words, /manufacturing_backend\.field\.product Giỏ trái cây /)
  assert.match(words, /manufacturing_backend\.field\.variant BASKET · Giỏ trái cây \(Lớn\) /)
  assert.match(words, /manufacturing_backend\.bom\.versionShort v2 /)
  assert.match(words, /manufacturing_backend\.field\.batch 10 kg/)
  assert.equal(bomDefinition.title(contextOf(data())), 'BTP-01 v2')
})

test('a reader who cannot open the catalogue reads the product and variant without links', () => {
  const header = html(
    bomDefinition.header!(contextOf(data({ can: { productPage: false, variantPage: false } }))),
  )
  assert.deepEqual(productLinks(header), [])
  assert.match(text(header), /Giỏ trái cây/)
  assert.equal(html(bomDefinition.header!(contextOf(data(), true))), '')
})

test('the settings are two titled cards whose short values take short controls', () => {
  const body = html(bomDefinition.body!(contextOf(data())))
  for (const title of ['bom.what', 'bom.checks'])
    assert.match(
      body,
      new RegExp(`data-ui="surface-title"[^>]*>(?:<[^>]*>)*manufacturing_backend\\.${title}<`),
    )
  const control = (name: string) => {
    const found = body.match(
      new RegExp(`<[^>]*data-ui="field"[^>]*>(?:(?!data-ui="field")[\\s\\S])*?name="${name}"`),
    )
    assert.ok(found, `Expected the ${name} field`)
    return found[0]
  }
  for (const name of ['productQty', 'unitWeight', 'weightTolerance'])
    assert.match(control(name), /data-width="sm"/, name)
  for (const name of ['productUomId', 'consumption']) assert.match(control(name), /data-width="md"/, name)
  for (const name of ['phMin', 'phMax']) assert.match(control(name), /data-width="xs"/, name)
  // Only the first version names the family's code; a later one takes it when approved.
  assert.doesNotMatch(body, /name="code"/)
  assert.match(html(bomDefinition.body!(contextOf(data({ record: { id: 'bom-1' } })))), /name="code"[^>]*/)
  // A saved BOM names its product in the strip, not in a field.
  assert.doesNotMatch(body, /name="productId"/)
  assert.match(html(bomDefinition.body!(contextOf(data(), true))), /manufacturing-bom-productId/)
})

test('a save keeps the product of a saved BOM, which has no product field', () => {
  const input = bomDefinition.commands!.save!.input!(new FormData(), contextOf(data()), {} as never)
  assert.equal((input as Row).productId, 'basket')
})

test('every grid is an editor bound to the form for who may save, and a read-only FaifoGrid otherwise', () => {
  const editing = linesGrid(contextOf(data()))
  assert.deepEqual(
    [editing.name, editing.form, editing.carry, editing.readOnly, editing.removable],
    ['lines', 'manufacturing-bom-form', '{"added":[],"updated":[],"removed":[],"order":null}', false, true],
  )
  assert.deepEqual(
    editing.columns.map((column) => [column.key, column.width]),
    [
      ['productId', 280],
      ['productQty', 112],
      ['productUomId', 128],
      ['lossPercent', 104],
    ],
    'a BOM without operations has no operation column',
  )
  const withOperations = linesGrid(
    contextOf(data({ record: { operations: [{ id: 'op', name: 'Nấu', durationExpected: 30 }] } })),
  )
  assert.equal(withOperations.columns.at(-1)?.key, 'operationId')

  const reader = contextOf(data({ can: { save: false } }))
  for (const grid of [operationsGrid(reader), linesGrid(reader), byproductsGrid(reader)]) {
    assert.equal(grid.readOnly, true)
    assert.equal(grid.name, undefined)
    assert.equal(grid.form, undefined)
    assert.equal(grid.newRows, undefined)
    assert.ok(grid.columns.every((column) => column.editable === false))
  }
  const body = html(bomDefinition.body!(reader))
  assert.doesNotMatch(body, /data-ui="data-table"/)
  assert.match(body, /manufacturing-bom-lines/)
})

test('the rail sums up the BOM and lists its versions, this one in bold and the others linked', () => {
  const rail = html(bomDefinition.pageAside!(contextOf(data())))
  const words = text(rail)
  assert.match(words, /manufacturing_backend\.field\.batch 10 kg/)
  assert.match(words, /manufacturing_backend\.consumption\.strict/)
  assert.match(words, /manufacturing_backend\.bom\.requestedBy Thợ nấu/)
  assert.doesNotMatch(words, /bom\.approvedBy/, 'a draft has no approver yet')
  assert.deepEqual(
    [...rail.matchAll(/href="(\/admin\/manufacturing\/boms\/[^"]*)"/g)].map(([, href]) => href),
    ['/admin/manufacturing/boms/bom-1?lang=vi'],
  )
  assert.match(rail, /<strong[^>]*data-weight="semibold"[^>]*>(?:<!--[^>]*-->)*v2</)
  assert.equal(bomDefinition.pageAsideBreakpoint, 'wide')
  assert.equal(bomDefinition.pageAside!(contextOf(data(), true)), undefined)
})
