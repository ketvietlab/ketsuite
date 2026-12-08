import { variantPageInput } from '../packages/ketsuite/src/modules/product_backend/screens/template/variants-card.tsx'
import { packagingGridConfig } from '../packages/ketsuite/src/modules/product_backend/screens/template/packaging-grid.tsx'
import { recordDraftHasChanges } from '../packages/ketsuite/src/ui/client/record-runtime.tsx'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderToString } from '@ketvietlab/ketjs-view'
import type { JSXChild, TemplateResult } from '@ketvietlab/ketjs-view'
import type { RecordContext } from '../packages/ketsuite/src/ui/client/record-runtime.tsx'
import type { VariantEditorSetup } from '../packages/ketsuite/src/ui/client/variant-editor-view.tsx'
import {
  productTemplateDefinition as templateModalDefinition,
  templatePageDefinition,
} from '../packages/ketsuite/src/modules/product_backend/screens/template/page.tsx'
import { parseNumber } from '../packages/ketsuite/src/modules/product_backend/screens/template/shared.ts'
import type {
  TemplateModalData,
  TemplateRecord,
  WarehouseRow,
  WorkspaceVariant,
} from '../packages/ketsuite/src/modules/product_backend/screens/template/types.ts'
import { supplierGridConfig } from '../packages/ketsuite/src/modules/product_backend/screens/template/supplier-grid.tsx'
import { workspaceMessages } from '../packages/ketsuite/src/modules/product_backend/screens/template/workspace-words.ts'

test('product copy keeps its source on the island before fragment navigation updates the URL', () => {
  const context = templatePageDefinition('source /?&').context
  assert.ok('route' in context)
  const route = new URL(context.route('new', true), 'http://localhost')
  assert.equal(route.searchParams.get('duplicate'), 'source /?&')
  assert.ok(!context.query?.includes('duplicate'), 'the previous page cannot override the requested source')
  assert.equal(
    new URL(context.route('saved', false), 'http://localhost').searchParams.has('duplicate'),
    false,
  )
  const empty = templatePageDefinition().context
  assert.ok('route' in empty)
  assert.equal(new URL(empty.route('new', true), 'http://localhost').searchParams.has('duplicate'), false)
})

// The Store and Mirror behind the page are the suite's (test/record-page-runtime.test.ts);
// what is the product's own is the request it asks them to read.
test('product page reads its context through the record page runtime, in its tenant scope', async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'location')
  Object.defineProperty(globalThis, 'location', {
    value: new URL(
      'https://product.test/admin/product/templates/new?company=commerce&branch=store&duplicate=old',
    ),
    configurable: true,
  })
  const lifetime = new AbortController()
  t.after(() => {
    lifetime.abort()
    if (original) Object.defineProperty(globalThis, 'location', original)
    else Reflect.deleteProperty(globalThis, 'location')
  })
  const definition = templatePageDefinition('requested')
  assert.ok('route' in definition.context)
  assert.ok(definition.pageRuntime, 'the product page keeps its state in the record page runtime')
  const runtime = definition.pageRuntime()
  runtime.attach(lifetime.signal)
  const fetcher = t.mock.method(globalThis, 'fetch', async (target: string, init: RequestInit) => {
    const url = new URL(target)
    assert.equal(url.origin, 'https://product.test')
    assert.equal(url.pathname, '/admin/product/templates/new/context')
    assert.equal(url.searchParams.get('company'), 'commerce')
    assert.equal(url.searchParams.get('branch'), 'store')
    assert.equal(url.searchParams.get('duplicate'), 'requested')
    assert.equal(init.credentials, 'same-origin')
    return Response.json({ data: { record: { revisionId: '1' } } })
  })
  const answer = await runtime.read(
    definition.context.route('new', true),
    new AbortController().signal,
    definition.context.query,
  )
  assert.deepEqual(answer, { ok: true, value: { data: { record: { revisionId: '1' } } } })
  assert.equal(fetcher.mock.callCount(), 1)
  // The save names no form schema: its fields are filtered by permission and extended by
  // other modules, so `product.saveRecord` is what validates them.
  assert.equal(definition.commands?.save?.form, undefined)
})

// The product page (product_backend/screens/template/page.tsx): what it renders
// for whom, and what each command sends.

type Options = {
  creating?: boolean
  dialog?: { name: string; params: Record<string, string> } | null
  state?: Record<string, string>
}

const contextOf = (data: TemplateModalData, options: Options = {}): RecordContext<TemplateModalData> => ({
  kind: 'product.template',
  id: options.creating ? 'new' : data.record.id,
  creating: options.creating === true,
  tab: '',
  data,
  t: (key, params) => (params ? `${key}${JSON.stringify(params)}` : key),
  outcome: () => null,
  fieldError: () => null,
  draft: (_name, fallback = '') => fallback,
  draftChecked: (_name, _value, fallback = false) => fallback,
  busy: false,
  dialog: options.dialog ?? null,
  href: () => '',
  presentation: 'page',
  state: (key, fallback = '') => options.state?.[key] ?? fallback,
})

const record = (overrides: Partial<TemplateRecord> = {}): TemplateRecord => ({
  id: 'tpl-1',
  revisionId: 'rev-1',
  name: 'Serum',
  type: 'goods',
  categoryId: null,
  brandId: null,
  uomId: 'bottle',
  origin: null,
  description: null,
  listPrice: '250000',
  compareAtPrice: null,
  hsCode: null,
  saleOk: true,
  purchaseOk: true,
  defaultCode: 'SR-01',
  barcode: null,
  weight: null,
  volume: null,
  costPrice: '100000',
  defaultVariantId: 'tpl-1:default',
  updatedAt: null,
  active: true,
  isStorable: true,
  tracking: 'none',
  ...overrides,
})

const warehouse = (overrides: Partial<WarehouseRow> = {}): WarehouseRow => ({
  id: 'wh',
  name: 'Kho chính',
  code: 'WH',
  onHand: 10,
  reserved: 2,
  available: 8,
  incoming: 5,
  outgoing: 0,
  forecasted: 15,
  orderpoints: [],
  ...overrides,
})

const setup = (): VariantEditorSetup => ({
  templateId: 'tpl-1',
  listPrice: '250000',
  lines: [
    {
      attributeId: 'size',
      name: 'Dung tích',
      createVariant: 'always',
      displayType: 'select',
      values: [
        { valueId: '30', name: '30 ml', priceExtra: '0' },
        { valueId: '50', name: '50 ml', priceExtra: '80000' },
      ],
    },
  ],
  catalogue: [
    {
      attributeId: 'size',
      name: 'Dung tích',
      createVariant: 'always',
      values: [
        { valueId: '30', name: '30 ml' },
        { valueId: '50', name: '50 ml' },
        { valueId: '100', name: '100 ml' },
      ],
    },
    { attributeId: 'color', name: 'Màu', createVariant: 'always', values: [{ valueId: 'red', name: 'Đỏ' }] },
  ],
  variants: [
    {
      id: 'v30',
      valueIds: { size: '30' },
      defaultCode: 'SR-30',
      barcode: '8930000000301',
      weight: '0.1',
      volume: '0',
      active: true,
      images: [],
    },
    {
      id: 'v50',
      valueIds: { size: '50' },
      defaultCode: 'SR-50',
      barcode: null,
      weight: '0',
      volume: '0',
      active: true,
      images: [],
    },
  ],
})

const data = (overrides: Partial<TemplateModalData> = {}): TemplateModalData => ({
  record: record(),
  images: [],
  hasVariants: false,
  variantSetup: { ...setup(), lines: [], variants: [] },
  types: ['goods', 'service'],
  categories: [{ value: 'care', label: 'Chăm sóc da' }],
  uoms: [
    { value: 'bottle', label: 'Chai' },
    { value: 'box6', label: 'Hộp 6', description: '6 Chai' },
  ],
  uomName: 'Chai',
  brands: [],
  stockEnabled: true,
  permissions: {
    save: true,
    archive: true,
    duplicate: true,
    money: true,
    setBarcode: true,
    setCost: true,
    configureStock: true,
    uploadImage: true,
    removeImage: true,
    saveVariantSetup: true,
    configureAttributes: true,
    orderpoints: true,
  },
  lang: 'vi',
  extensionTabs: [
    { id: 'cosmetic_usage_care', label: 'Chu kỳ sử dụng', island: 'cosmetic-care.product-cycle' },
  ],
  collaboration: [{ id: 'product_mail_backend', island: 'mail.chatter' }],
  packagings: [{ id: 'box6', name: 'Hộp 6', quantity: 6 }],
  variants: [],
  stock: {
    tracked: true,
    tracking: 'none',
    warehouses: [warehouse()],
    totals: { onHand: 10, reserved: 2, available: 8, incoming: 5, outgoing: 0, forecasted: 15 },
    inUse: true,
  },
  sales: { days: 30, quantity: 4, revenue: 1000000, orders: 3, lastAt: null },
  vendors: [],
  margin: { profit: 150000, percent: 60 },
  uomLocked: false,
  issues: [],
  completeness: {
    score: 50,
    items: [
      { key: 'image', done: false },
      { key: 'categoryId', done: true },
    ],
  },
  links: {
    forecast: '/admin/stock/forecast?productId=tpl-1%3Adefault',
    orders: '/admin/sales/orders?q=Serum',
    vendorPricelists: '/admin/purchase/vendor-pricelists?q=Serum',
    list: '/admin/product/templates',
  },
  ...overrides,
})

const render = (child: JSXChild | undefined): string => renderToString(child as TemplateResult)
const form = (values: Record<string, string | string[]>): FormData => {
  const body = new FormData()
  for (const [name, value] of Object.entries(values))
    for (const item of Array.isArray(value) ? value : [value]) body.append(name, item)
  return body
}
const commands = templateModalDefinition.commands!

test('P8 Commerce combines inventory tracking and maps all three modes to the existing command', () => {
  for (const [mode, isStorable, tracking] of [
    ['none', false, 'none'],
    ['quantity', true, 'none'],
    ['lot', true, 'lot'],
  ] as const) {
    const c = contextOf(
      Object.assign(data({ record: record({ isStorable, tracking }) }), {
        inventoryTracking: 'combined' as const,
      }),
    )
    const html = render(templateModalDefinition.body!(c))
    assert.ok(control(html, 'inventoryTracking'))
    assert.equal(control(html, 'isStorable'), '')
    assert.equal(control(html, 'tracking'), '')
    assert.doesNotMatch(
      html.match(/<select[^>]*name="inventoryTracking"[\s\S]*?<\/select>/)?.[0] ?? '',
      /value="serial"/,
    )
    const input = commands.save!.input(form({ name: 'Serum', inventoryTracking: mode }), c, {})
    assert.equal(input.isStorable, isStorable)
    assert.equal(input.tracking, tracking)
    const omitted = commands.save!.input(form({ name: 'Renamed' }), c, {})
    assert.equal(Object.hasOwn(omitted, 'isStorable'), false)
    assert.equal(Object.hasOwn(omitted, 'tracking'), false)
  }
})

test('P8 Commerce keeps locked and legacy serial stock setup out of saves', () => {
  for (const extra of [{ stockLocked: true }, { tracking: 'serial' }]) {
    const c = contextOf(
      Object.assign(data({ record: record(extra) }), { inventoryTracking: 'combined' as const }),
    )
    const html = render(templateModalDefinition.body!(c))
    assert.match(control(html, 'inventoryTracking'), /disabled/)
    const input = commands.save!.input(form({ name: 'Renamed', inventoryTracking: 'none' }), c, {})
    assert.equal(Object.hasOwn(input, 'isStorable'), false)
    assert.equal(Object.hasOwn(input, 'tracking'), false)
  }
  const c = contextOf(
    Object.assign(data({ permissions: { ...data().permissions, configureStock: false } }), {
      inventoryTracking: 'combined' as const,
    }),
  )
  assert.match(control(render(templateModalDefinition.body!(c)), 'inventoryTracking'), /disabled/)
  assert.equal(
    Object.hasOwn(commands.save!.input(form({ inventoryTracking: 'lot' }), c, {}), 'tracking'),
    false,
  )
})

test('P8 Commerce preserves tracking drafts and attaches domain refusals to the combined field', () => {
  const c = contextOf(Object.assign(data(), { inventoryTracking: 'combined' as const }))
  c.draft = (name, fallback = '') => (name === 'inventoryTracking' ? 'lot' : fallback)
  c.fieldError = (name) => (name === 'tracking' ? 'Stock changed while you were editing' : null)
  const html = render(templateModalDefinition.body!(c))
  assert.match(
    html.match(/<select[^>]*name="inventoryTracking"[\s\S]*?<\/select>/)?.[0] ?? '',
    /value="lot"[^>]*selected|selected[^>]*value="lot"/,
  )
  assert.match(html, /Stock changed while you were editing/)
})

test('P8 Commerce defaults new goods to quantity, keeps duplicate modes and hides service tracking', () => {
  const c = contextOf(
    Object.assign(data({ record: record({ isStorable: false }) }), {
      inventoryTracking: 'combined' as const,
    }),
    { creating: true },
  )
  const select = (html: string) =>
    html.match(/<select[^>]*name="inventoryTracking"[\s\S]*?<\/select>/)?.[0] ?? ''
  assert.match(
    select(render(templateModalDefinition.body!(c))),
    /value="quantity"[^>]*selected|selected[^>]*value="quantity"/,
  )
  c.data.duplicateSourceId = 'source'
  assert.match(
    select(render(templateModalDefinition.body!(c))),
    /value="none"[^>]*selected|selected[^>]*value="none"/,
  )
  c.data.record.tracking = 'serial'
  assert.match(
    select(render(templateModalDefinition.body!(c))),
    /value="quantity"[^>]*selected|selected[^>]*value="quantity"/,
  )
  c.draft = (name, fallback = '') => (name === 'type' ? 'service' : fallback)
  assert.equal(control(render(templateModalDefinition.body!(c)), 'inventoryTracking'), '')
  const input = commands.create!.input!(
    form({ name: 'Service', type: 'service', uomId: 'bottle', inventoryTracking: 'lot' }),
    c,
    {},
  )
  assert.equal(Object.hasOwn(input, 'tracking'), false)
  assert.equal(Object.hasOwn(input, 'isStorable'), false)
})

test('P45 combo form switches by native type state, preserves choice drafts and omits stock/variant fields', () => {
  const c = contextOf(
    data({ types: ['goods', 'service', 'combo'], combos: [{ value: 'choice', label: 'Choice' }] }),
    { creating: true },
  )
  const selected = Array.from({ length: 11 }, (_, i) => `choice-${i}`).join(',')
  c.draft = (name, fallback = '') => (name === 'type' ? 'combo' : name === 'comboIds' ? selected : fallback)
  const html = render(templateModalDefinition.body!(c))
  assert.match(html, /data-record-state="type"/)
  assert.match(html, /product_backend.ws.field.comboIds/)
  assert.match(html, /choice-10/)
  for (const name of ['isStorable', 'tracking', 'costPrice']) assert.equal(control(html, name), '')
  assert.ok(uomConfig(html), 'a combo picks its unit as a product does')
  const input = commands.create!.input!(
    form({
      name: 'Combo',
      type: 'combo',
      comboIds: selected,
      uomId: 'each',
      isStorable: '1',
      costPrice: '100',
    }),
    c,
    {},
  ) as Record<string, unknown>
  assert.deepEqual(input.comboIds, selected.split(','))
  assert.equal(Object.hasOwn(input, 'isStorable'), false)
  assert.equal(Object.hasOwn(input, 'costPrice'), false)
  c.creating = false
  c.data = data({
    record: record({ type: 'combo', comboIds: ['choice'] }),
    combos: [{ value: 'choice', label: 'Choice' }],
    permissions: { save: false, saveRecord: false },
  })
  const readonly = render(templateModalDefinition.body!(c))
  assert.match(readonly, /Choice/)
  assert.doesNotMatch(readonly, /product-configure-attributes|product-add-packaging/)
  assert.doesNotMatch(readonly, /product_backend.ws.marginLabel/)
})
const dialogs = templateModalDefinition.dialogs!
/** The configs of the page's relation pickers, as their islands carry them. */
const relationConfigs = (html: string): Array<Record<string, any>> =>
  [...html.matchAll(/data-island="backend.relation-select" data-props="([^"]+)"/g)].map(
    (match) => JSON.parse(match[1]!.replaceAll('&quot;', '"').replaceAll('&amp;', '&')).config,
  )
const uomConfig = (html: string) => relationConfigs(html).find((config) => config.name === 'uomId')

/** The opening tag of the control a field renders, by its name. */
const control = (html: string, name: string): string =>
  new RegExp(`<(?:input|select|textarea)[^>]*name="${name.replace(/[.[\]]/gu, '\\$&')}"[^>]*>`, 'u').exec(
    html,
  )?.[0] ?? ''

test('product page: one form spans the record cards; cards other modules add follow it with their own islands', () => {
  const html = render(templateModalDefinition.body!(contextOf(data())))
  const formStart = html.indexOf('id="product-record"')
  const formEnd = html.indexOf('</form>', formStart)
  assert.ok(formStart > 0, 'the record form renders')
  for (const title of ['ws.general', 'ws.media', 'ws.pricing', 'ws.inventory', 'ws.p27.title']) {
    const at = html.indexOf(title)
    assert.ok(at > formStart && at < formEnd, `${title} sits inside the record form`)
  }
  assert.ok(html.indexOf('ws.vendors') > formEnd, 'supplier card saves independently after the product form')
  // The usage-cycle joint keeps its card, outside the form: its island carries forms of its own.
  const cycle = html.indexOf('data-island="cosmetic-care.product-cycle"')
  assert.ok(cycle > formEnd, 'the usage cycle card follows the form')
  assert.match(
    html,
    /data-island="cosmetic-care.product-cycle" data-props="\{&quot;templateId&quot;:&quot;tpl-1&quot;,&quot;locale&quot;:&quot;vi&quot;\}"/,
  )
  assert.match(html, />Chu kỳ sử dụng</)
  assert.match(
    html,
    /data-island="mail.chatter" data-props="\{&quot;resModel&quot;:&quot;product.Template&quot;,&quot;resId&quot;:&quot;tpl-1&quot;/,
  )
})

test('product page: a reader who may not save sees facts, not controls, and no save or duplicate', () => {
  const c = contextOf(data({ permissions: { money: true } }))
  const html = render(templateModalDefinition.body!(c))
  assert.doesNotMatch(html, /id="product-record"/)
  assert.doesNotMatch(html, /name="listPrice"/)
  assert.match(html, /data-ui="description-list"/)
  const boxed = render(
    templateModalDefinition.body!(
      contextOf(data({ permissions: { money: true }, record: { ...data().record, uomId: 'box6' } })),
    ),
  )
  assert.match(boxed, /Hộp 6 · 6 Chai/, 'a derived unit read back names what it counts')
  const actions = render(templateModalDefinition.pageActions!(c))
  assert.doesNotMatch(actions, /ws\.save|ws\.duplicate|ws\.archive/)
  assert.match(actions, /ws\.back/)
})

test('product page: a product with variants edits identity, measures and cost per variant, not on the template', () => {
  const variants = setup()
  const html = render(
    templateModalDefinition.body!(
      contextOf(
        data({
          hasVariants: true,
          variantSetup: variants,
          variants: [
            {
              id: 'v30',
              label: '30 ml',
              defaultCode: 'SR-30',
              barcode: '8930000000301',
              weight: '0.1',
              volume: null,
              active: true,
              price: '250000',
              costPrice: '90000',
              image: null,
              available: 3,
            },
            {
              id: 'v50',
              label: '50 ml',
              defaultCode: 'SR-50',
              barcode: null,
              weight: null,
              volume: null,
              active: true,
              price: '330000',
              costPrice: null,
              image: null,
              available: 0,
            },
          ],
        }),
      ),
    ),
  )
  for (const name of ['defaultCode', 'barcode', 'weight', 'volume', 'costPrice'])
    assert.equal(control(html, name), '', `${name} is per variant`)
  assert.match(html, /ws\.identityVariants/)
  assert.match(html, /ws\.measureVariants/)
  assert.match(html, /ws\.costVariants/)
  assert.match(html, /data-ui="disclosure-leading"/)
  // No variant dialog (T-35): its fields are typed on the line, each once.
  assert.doesNotMatch(html, /dialog=editVariant/)
  for (const field of ['defaultCode', 'barcode', 'hsCode', 'weight', 'volume', 'costPrice', 'active'])
    assert.equal(html.match(new RegExp(`name="variants\\.v50\\.${field}"`, 'gu'))?.length, 1, field)
  // Without the packaging barcode right, each packaging's barcode is read, not typed.
  assert.equal(control(html, 'variants.v50.packaging.box6'), '')
  assert.match(html, /ws\.packagingBarcode · Hộp 6/)
  assert.match(html, /name="variantPrice.50"/)
  for (const group of ['identity', 'price', 'shipping'])
    assert.match(html, new RegExp(`ws\\.variantGroup\\.${group}`), group)
  assert.doesNotMatch(html, /name="extra\./)
  const reader = render(
    templateModalDefinition.body!(
      contextOf(
        data({
          hasVariants: true,
          variantSetup: variants,
          permissions: { ...data().permissions, saveVariantSetup: false },
        }),
      ),
    ),
  )
  assert.doesNotMatch(reader, /dialog=editVariant/)
})

test('product page: pictures are a picture grid that uploads and removes through forms of their own', () => {
  const images = [
    { mediaId: 'media-1', attachmentId: 'att-1', alt: null, primary: true },
    { mediaId: 'media-2', attachmentId: 'att-2', alt: 'Back', primary: false },
  ]
  const html = render(templateModalDefinition.body!(contextOf(data({ images }))))
  const grid = html.match(/data-ui="picture-grid"[\s\S]*?<\/ul>/)?.[0] ?? ''
  assert.ok(grid, 'the media card holds a picture grid')
  assert.doesNotMatch(html, /data-ui="media-gallery"/, 'the read-only gallery is gone')
  assert.match(html, /<input[^>]*id="product-image-file"[^>]*name="image"[^>]*form="product-image-add"/)
  assert.match(grid, /data-picture-id="media-1"/)
  assert.match(grid, /data-picture-id="media-2"/)
  // Both forms sit outside the page's save form, which the grid is drawn in.
  const page = html.match(/<form[^>]*id="product-record"[\s\S]*?<\/form>/)?.[0] ?? ''
  assert.doesNotMatch(page, /id="product-image-add"/)
  assert.match(html, /<form[^>]*data-record-dropzone=""[^>]*id="product-image-add"/)
  assert.match(html, /<form[^>]*id="product-image-remove"[\s\S]*?name="mediaId"/)
  // Who may only look sees the pictures without a picker that can add.
  const reader = render(
    templateModalDefinition.body!(
      contextOf(
        data({
          images,
          permissions: { ...data().permissions, uploadImage: false, removeImage: false, viewImages: true },
        }),
      ),
    ),
  )
  assert.doesNotMatch(reader, /id="product-image-file"/)
  assert.doesNotMatch(reader, /data-ui="picture-grid-add"/)
  assert.doesNotMatch(reader, /id="product-image-add"/)
  assert.doesNotMatch(reader, /id="product-image-remove"/)
  // The preview dialog still opens for them: the picture actions are not locked.
  assert.match(reader, /data-picture-action="preview">(?:<!--k\[-->)*<button(?![^>]*disabled)/)
  assert.doesNotMatch(reader, /data-picture-action="remove"/)
  // Who may remove but not upload keeps the remove action.
  const remover = render(
    templateModalDefinition.body!(
      contextOf(
        data({
          images,
          permissions: { ...data().permissions, uploadImage: false, removeImage: true, viewImages: true },
        }),
      ),
    ),
  )
  assert.doesNotMatch(remover, /data-ui="picture-grid-add"/)
  assert.match(remover, /data-picture-action="remove">(?:<!--k\[-->)*<button(?![^>]*disabled)/)
  assert.match(remover, /<form[^>]*id="product-image-remove"/)
})

test('product page: Move handles reorder the pictures through a form of their own', () => {
  const images = [
    { mediaId: 'media-1', attachmentId: 'att-1', alt: null, primary: true },
    { mediaId: 'media-2', attachmentId: 'att-2', alt: 'Back', primary: false },
  ]
  const permissions = (reorderImage: boolean) => ({ ...data().permissions, viewImages: true, reorderImage })
  const html = render(
    templateModalDefinition.body!(contextOf(data({ images, permissions: permissions(true) }))),
  )
  assert.match(html, /data-picture-action="move">(?:<!--k\[-->)*<button(?![^>]*disabled)/)
  const page = html.match(/<form[^>]*id="product-record"[\s\S]*?<\/form>/)?.[0] ?? ''
  assert.doesNotMatch(page, /id="product-image-add-reorder"/, 'the reorder form sits outside the save form')
  assert.match(html, /<form[^>]*id="product-image-add-reorder"[\s\S]*?name="ids" value=""/)
  // Whoever may not reorder, and an archived product, keep the order as it is.
  for (const [label, pageData] of [
    ['viewer', data({ images, permissions: permissions(false) })],
    ['archived', data({ images, permissions: permissions(true), record: record({ active: false }) })],
  ] as const) {
    const other = render(templateModalDefinition.body!(contextOf(pageData)))
    assert.doesNotMatch(other, /data-picture-action="move"/, label)
    assert.doesNotMatch(other, /id="product-image-add-reorder"/, label)
  }
  const c = contextOf(data())
  assert.equal(commands.reorderImages!.fn, 'product_media.reorderMedia')
  assert.deepEqual(commands.reorderImages!.input(form({ ids: '["media-2","media-1"]' }), c, {}), {
    templateId: c.id,
    ids: ['media-2', 'media-1'],
  })
  assert.deepEqual(commands.reorderImages!.input(form({ ids: 'media-2,media-1' }), c, {}), {
    templateId: c.id,
    ids: [],
  })
})

test('product page: islands other modules fill into template.media sit under the pictures, given the template', () => {
  const images = [{ mediaId: 'media-1', attachmentId: 'att-1', alt: null, primary: true }]
  const html = render(
    templateModalDefinition.body!(
      contextOf(data({ images, mediaExtension: [{ id: 'channel', island: 'channel.template-media' }] })),
    ),
  )
  const grid = html.indexOf('data-ui="picture-grid"')
  const placed = html.indexOf('data-island="channel.template-media"')
  assert.ok(grid > 0 && placed > grid, 'the island follows the picture grid')
  assert.match(
    html,
    /data-island="channel.template-media" data-props="\{&quot;templateId&quot;:&quot;tpl-1&quot;\}"/,
  )
  // With no picture to show and none to add, the island still has its place under the empty state.
  const empty = render(
    templateModalDefinition.body!(
      contextOf(
        data({
          images: [],
          mediaExtension: [{ id: 'channel', island: 'channel.template-media' }],
          permissions: { ...data().permissions, uploadImage: false, viewImages: true },
        }),
      ),
    ),
  )
  assert.match(empty, /data-island="channel.template-media"/)
  // Nothing filled, nothing placed.
  assert.doesNotMatch(
    render(templateModalDefinition.body!(contextOf(data({ images })))),
    /channel\.template-media/,
  )
})

test('product page: fields another role or the stock own are locked with the reason, and left out of the save', () => {
  const c = contextOf(
    data({
      uomLocked: true,
      permissions: { ...data().permissions, configureStock: false, setCost: false },
    }),
  )
  const html = render(templateModalDefinition.body!(c))
  for (const name of ['isStorable', 'tracking'])
    assert.match(control(html, name), /disabled/, `${name} is locked`)
  assert.equal(uomConfig(html)?.disabled, true, 'uomId is locked')
  assert.equal(uomConfig(html)?.manager?.saveFunction, undefined, 'a locked unit offers no create')
  assert.match(html, /ws\.uomLocked/)
  assert.match(html, /ws\.stockSetup/)
  assert.match(control(html, 'type'), /disabled/, 'the type is chosen once, at creation')
  const input = commands.save!.input(form({ name: 'Serum', listPrice: '250000' }), c, {})
  assert.equal(Object.hasOwn(input, 'uomId'), false, 'a locked unit is not sent, so it is kept')
  for (const name of ['costPrice']) assert.match(control(html, name), /disabled/, `${name} is locked`)
  const locked = commands.save!.input(form({ name: 'Serum', costPrice: '1', isStorable: '1' }), c, {})
  for (const name of ['costPrice', 'isStorable', 'tracking'])
    assert.equal(Object.hasOwn(locked, name), false, `a locked ${name} is not sent`)
})

test('product page: physical stock locks cost and tracking without resetting omitted controls on save', () => {
  const values = data()
  const c = contextOf(data({ ...values, record: { ...values.record, stockLocked: true } }))
  const html = render(templateModalDefinition.body!(c))
  for (const name of ['costPrice', 'isStorable', 'tracking'])
    assert.match(control(html, name), /disabled/, `${name} is locked by physical positions`)
  assert.match(html, /ws\.stockLocked/)
  const input = commands.save!.input(form({ name: 'Updated name', listPrice: '250000' }), c, {})
  for (const name of ['costPrice', 'isStorable', 'tracking'])
    assert.equal(Object.hasOwn(input, name), false, `saving another field preserves ${name}`)
  assert.equal(input.name, 'Updated name')
})

test('product page: a warehouse manager edits the stock setup and sends no general field', () => {
  const c = contextOf(
    data({
      permissions: {
        ...data().permissions,
        save: false,
        saveRecord: true,
        setCost: false,
        configureStock: true,
      },
    }),
  )
  const html = render(templateModalDefinition.body!(c))
  assert.match(html, /id="product-record"/, 'the page is a form for whoever saves any group')
  for (const name of ['name', 'listPrice', 'weight'])
    assert.match(control(html, name), /disabled/, `${name} is a general field`)
  assert.equal(html.match(/ws\.generalSetup/g)?.length, 1, 'the reason is said once, above the form')
  assert.match(html, /ws\.generalLockedTitle/)
  for (const name of ['barcode', 'hsCode', 'isStorable', 'tracking'])
    assert.doesNotMatch(control(html, name), /disabled/, `${name} is stock setup`)
  const actions = render(templateModalDefinition.pageActions!(c))
  assert.match(actions, /ws\.save/)
  assert.doesNotMatch(actions, /ws\.duplicate/, 'a copy is a new product: general fields')
  const input = commands.save!.input(
    form({ barcode: '8930000000017', hsCode: '3304.99', isStorable: '1', tracking: 'lot', listPrice: '1' }),
    c,
    {},
  )
  assert.equal(commands.save!.fn, 'product.saveRecord')
  assert.deepEqual(input, {
    id: 'tpl-1',
    expectedRevisionId: 'rev-1',
    type: c.data.record.type,
    name: c.data.record.name,
    barcode: '8930000000017',
    hsCode: '3304.99',
    isStorable: true,
    tracking: 'lot',
  })
})

test('product page: the HS code is stock setup, locked and left out for a role without it', () => {
  const c = contextOf(data({ permissions: { ...data().permissions, setBarcode: false } }))
  const html = render(templateModalDefinition.body!(c))
  assert.match(control(html, 'hsCode'), /disabled/)
  assert.match(html, /ws\.hsSetup/, 'the reason is shown')
  for (const name of ['create', 'save'] as const)
    assert.equal(
      Object.hasOwn(commands[name]!.input(form({ name: 'Serum', hsCode: '3304.99' }), c, {}), 'hsCode'),
      false,
      `${name} leaves the HS code as saved`,
    )
})

test('product page: the status history names who archived or restored, with the reason', () => {
  const html = render(
    templateModalDefinition.pageAside!(
      contextOf(
        data({
          lifecycle: [
            {
              id: 'e2',
              active: true,
              reason: null,
              actor: null,
              actorName: null,
              occurredAt: '2026-10-02T03:00:00.000Z',
            },
            {
              id: 'e1',
              active: false,
              reason: 'Hết mùa bán',
              actor: 'u1',
              actorName: 'Lan Anh',
              occurredAt: '2026-10-01T03:00:00.000Z',
            },
          ],
        }),
      ),
    ),
  )
  assert.match(html, /data-ui="activity-timeline"/)
  assert.match(html, /Lan Anh/)
  assert.match(html, /Hết mùa bán/)
  assert.match(html, /ws\.lifecycleSystem/, 'a change with no person is the system')
})

test('product page: the sales tax is left to accounting, so no field shows it and no step writes it', () => {
  const html = render(templateModalDefinition.body!(contextOf(data())))
  assert.doesNotMatch(html, /name="taxId"/)
  // A save that sent an empty tax would clear the one accounting set.
  for (const name of ['create', 'save'] as const) {
    assert.deepEqual(
      (commands[name]!.also ?? []).filter((step) => step.fn.startsWith('account.')),
      [],
      `${name} writes nothing of accounting`,
    )
    assert.equal(Object.hasOwn(commands[name]!.input(form({}), contextOf(data()), {}), 'taxId'), false)
  }
})

test('product page: save reads numbers as the localized fields post them and sets the cost only when it changed', () => {
  const c = contextOf(data())
  const html = render(templateModalDefinition.body!(c))
  // Money and measures are localized number fields, so the design system's runtime posts their
  // plain decimal: "1.234" kg is a weight of 1.234, not 1234.
  for (const name of ['listPrice', 'compareAtPrice', 'costPrice', 'weight', 'volume'])
    assert.match(control(html, name), /data-number-locale="vi"/, `${name} is localized`)
  const typed = form({
    name: 'Serum',
    type: 'goods',
    uomId: 'bottle',
    listPrice: '250000',
    compareAtPrice: '300000',
    weight: '1.234',
    hsCode: '3304.99',
    saleOk: '1',
    costPrice: '100000',
  })
  const input = commands.save!.input(typed, c, {})
  assert.equal(input.listPrice, '250000')
  assert.equal(input.compareAtPrice, '300000')
  assert.equal(input.weight, '1.234')
  assert.equal(input.expectedRevisionId, 'rev-1')
  assert.equal(input.saleOk, true)
  assert.equal(input.purchaseOk, false)
  assert.ok(
    (commands.save!.also ?? []).every((step) => step.when?.(c, typed) === false),
    'one command saves the page: the make-to-order step needs manufacturing',
  )
  assert.equal(Object.hasOwn(input, 'costPrice'), false, 'the same cost is not sent again')
  assert.equal(
    Object.hasOwn(commands.save!.input(form({ name: 'Serum' }), c, {}), 'costPrice'),
    false,
    'a form without the cost leaves it alone',
  )
  assert.equal(commands.save!.input(form({ costPrice: '120000' }), c, {}).costPrice, '120000')
})

test('product page: numbers parse as posted, and in the reader’s language before the runtime has', () => {
  // What the localized fields post: a plain decimal, kept as it is.
  assert.equal(parseNumber('1.234', 'vi'), '1.234')
  assert.equal(parseNumber('-28600', 'vi'), '-28600')
  // Text not yet made plain is read as the reader writes numbers.
  assert.equal(parseNumber('1.250.000', 'vi'), '1250000')
  assert.equal(parseNumber('0,25', 'vi'), '0.25')
  assert.equal(parseNumber('0.25', 'vi'), '0.25', 'a dot that groups no thousands is a decimal point')
  assert.equal(parseNumber('1.250,5', 'vi'), '1250.5')
  assert.equal(parseNumber('1,250,000', 'en'), '1250000')
  assert.equal(parseNumber('  ', 'vi'), null)
  assert.equal(parseNumber('1.200.000 ₫', 'vi'), '1200000')
  // Text that is no number goes as typed, for the save to refuse on its field.
  assert.equal(parseNumber('abc', 'vi'), 'abc')
})

test('product page: stock by warehouse shows the min/max rules and sets them per warehouse', () => {
  const ruled = warehouse({
    orderpoints: [{ id: 'op', productId: 'tpl-1:default', minQuantity: 12, maxQuantity: 30, available: 8 }],
  })
  const c = contextOf(
    data({ stock: { ...data().stock!, warehouses: [ruled, warehouse({ id: 'wh2', name: 'Kho 2' })] } }),
  )
  const html = render(templateModalDefinition.body!(c))
  assert.match(html, /ws\.minStock/)
  assert.match(html, />12</)
  assert.match(html, />30</)
  assert.match(html, /ws\.levelsNone/, 'a warehouse without a rule says so')
  assert.match(html, /data-record-dialog="levels" data-record-param-id="wh2"/)
  const readOnly = render(
    templateModalDefinition.body!(
      contextOf(data({ permissions: { ...data().permissions, orderpoints: false } })),
    ),
  )
  assert.doesNotMatch(readOnly, /data-record-dialog="levels"/)

  const dialog = contextOf(c.data, { dialog: { name: 'levels', params: { id: 'wh' } } })
  const view = render(dialogs.levels!.view(dialog))
  assert.match(control(view, 'min.tpl-1:default'), /value="12"/)
  const input = commands.levels!.input(
    form({ 'min.tpl-1:default': '10', 'max.tpl-1:default': '' }),
    dialog,
    {},
  )
  assert.deepEqual(input, {
    templateId: 'tpl-1',
    warehouseId: 'wh',
    rules: [{ productId: 'tpl-1:default', minQuantity: '10', maxQuantity: null }],
  })
  assert.equal(commands.levels!.issueField!('rules.0.maxQuantity', form({}), dialog), 'max.tpl-1:default')
})

test('product page: attributes are added from a menu and managed in their own modal over the page', () => {
  const page = (permissions: Record<string, boolean>, state: Record<string, string> = {}) =>
    render(
      templateModalDefinition.body!(
        contextOf(
          data({
            hasVariants: true,
            variantSetup: setup(),
            permissions: { ...data().permissions, ...permissions },
          }),
          { state },
        ),
      ),
    )
  const html = page({ manageAttributes: true })
  // The section's button opens a menu of the attributes not used yet; choosing one adds its line at once.
  assert.match(html, /data-ui="menu-panel" id="product-add-attribute-panel" role="menu"/)
  assert.match(html, /name="__state\.attributeKeys" value="size,color"/)
  assert.doesNotMatch(html, /name="__addAttribute"/)
  assert.doesNotMatch(html, /name="__state\.attributeKeys" value="size,size"/)
  // Its last entry makes an attribute in the attribute's modal, over this page.
  assert.match(html, /href="\/\?record=product\.attribute%3Anew"[^>]*>[\s\S]*?p27\.addAttributeNew/)
  // Each line opens its attribute in that modal, beside the way to take it off.
  assert.match(
    html,
    /href="\/\?record=product\.attribute%3Asize"[^>]*aria-label="product_backend\.ws\.p27\.editAttribute: Dung tích"/,
  )
  assert.match(html, /aria-label="product_backend\.ws\.p27\.removeAttribute: Dung tích"/)
  // Who may not change attributes sees neither the gear nor the create entry; the menu stays.
  const reader = page({ manageAttributes: false })
  assert.doesNotMatch(reader, /record=product\.attribute/)
  assert.match(reader, /name="__state\.attributeKeys" value="size,color"/)
  // Every attribute in use: the menu says so.
  assert.match(page({ manageAttributes: true }, { attributeKeys: 'size,color' }), /p27\.addAttributeAllUsed/)
  // The page reads again when an attribute changes, keeping what was typed.
  assert.deepEqual(templateModalDefinition.refreshOn, ['product.attribute'])
})

test('product page: tag choices preview combinations and submit prices only with the page save', () => {
  const c = contextOf(data({ hasVariants: true, variantSetup: setup() }), {
    state: { attributeKeys: 'size', 'attributeValues.size': '30,50,100' },
  })
  const html = render(templateModalDefinition.body!(c))
  assert.match(html, /&quot;presentation&quot;:&quot;tags&quot;/)
  assert.match(html, /name="variantPrice.100"/)
  assert.match(html, /data-ui="disclosure-leading"/)
  assert.doesNotMatch(html, /data-record-dialog="configureAttributes"|name="extra\./)
  assert.equal(dialogs.configureAttributes, undefined)
  const submitted = form({
    attributeKeys: 'size',
    'attributeValues.size': '30,100',
    'variantPrice.30': '125000',
    'variantPrice.100': '',
  })
  assert.deepEqual(variantPageInput(submitted, c), {
    attributeLines: [
      {
        attributeId: 'size',
        values: [
          { valueId: '30', priceExtra: '0' },
          { valueId: '100', priceExtra: '0' },
        ],
      },
    ],
    variantPrices: { '30': '125000', '100': null },
  })
  const locked = contextOf(
    data({ permissions: { ...data().permissions, configureAttributes: false, saveVariantSetup: false } }),
  )
  assert.deepEqual(variantPageInput(submitted, locked), {})
})

test('product page: extending an attribute preserves the existing variant own price', () => {
  const c = contextOf(
    data({
      hasVariants: true,
      variantSetup: setup(),
      variants: [
        {
          id: 'v30',
          label: '30 ml',
          defaultCode: 'SR-30',
          barcode: null,
          weight: null,
          volume: null,
          active: true,
          price: '125000',
          listPriceOverride: '125000',
          costPrice: null,
          image: null,
        },
      ],
    }),
    { state: { attributeKeys: 'size,color', 'attributeValues.color': 'red' } },
  )
  const html = render(templateModalDefinition.body!(c))
  assert.match(html, /name="variantPrice.30,red"[^>]*value="125\.000"/)
  assert.match(html, /SR-30/)
})

const lineRows = (): WorkspaceVariant[] => [
  {
    id: 'v30',
    label: '30 ml',
    defaultCode: 'SR-30',
    barcode: '8930000000301',
    weight: '0.1',
    volume: '0',
    active: true,
    price: '250000',
    costPrice: '90000',
    hsCode: null,
    image: null,
    packagingBarcodes: {},
  },
  {
    id: 'v50',
    label: '50 ml',
    defaultCode: 'SR-50',
    barcode: null,
    weight: '0',
    volume: '0',
    active: true,
    price: '330000',
    costPrice: null,
    hsCode: '33049930',
    image: null,
    packagingBarcodes: { box6: '18930000000502' },
  },
]
/** The page form as drawn for each variant, unchanged: what a save with nothing typed posts. */
const variantForm = (overrides: Record<string, string | null> = {}): FormData => {
  const values: Record<string, string> = { name: 'Serum' }
  for (const row of lineRows()) {
    const at = (field: string) => `variants.${row.id}.${field}`
    values[at('defaultCode')] = row.defaultCode ?? ''
    values[at('barcode')] = row.barcode ?? ''
    values[at('hsCode')] = row.hsCode ?? ''
    values[at('weight')] = (row.weight ?? '').replace('.', ',')
    values[at('volume')] = row.volume ?? ''
    values[at('costPrice')] = row.costPrice ?? ''
    values[at('packaging.box6')] = row.packagingBarcodes?.box6 ?? ''
    values[at('active')] = '1'
  }
  for (const [name, value] of Object.entries(overrides))
    if (value === null) delete values[name]
    else values[name] = value
  return form(values)
}
const variantPage = (permissions: Record<string, boolean> = {}, more: Partial<TemplateModalData> = {}) =>
  contextOf(
    data({
      hasVariants: true,
      variantSetup: setup(),
      variants: lineRows(),
      permissions: { ...data().permissions, packagingBarcodes: true, ...permissions },
      ...more,
    }),
  )

test('product page: the page save sends each variant only the fields typed on its line that changed', () => {
  const c = variantPage()
  const untouched = commands.save!.input(variantForm(), c, {}) as Record<string, unknown>
  assert.equal(Object.hasOwn(untouched, 'variants'), false, 'nothing typed sends no variants')
  const input = commands.save!.input(
    variantForm({
      'variants.v50.defaultCode': 'SR-50B',
      'variants.v50.weight': '0.25',
      'variants.v50.active': null,
      'variants.v50.costPrice': '95000',
      'variants.v50.hsCode': '3304.99.10',
      'variants.v50.packaging.box6': '',
    }),
    c,
    {},
  ) as { variants: unknown[] }
  assert.deepEqual(input.variants, [
    {
      id: 'v50',
      defaultCode: 'SR-50B',
      weight: '0.25',
      active: false,
      hsCode: '3304.99.10',
      costPrice: '95000',
      packagingBarcodes: { box6: null },
    },
  ])
  // An emptied cost keeps the stored one, as the dialog did; it is never sent empty.
  const empty = commands.save!.input(variantForm({ 'variants.v30.costPrice': '' }), c, {})
  assert.equal(Object.hasOwn(empty, 'variants'), false)
})

test('product page: a small weight or volume reads as stored and an untouched save leaves it', () => {
  const rows = lineRows().map((row) =>
    row.id === 'v30' ? { ...row, weight: '0.0005', volume: '0.0012' } : row,
  )
  const c = variantPage({}, { variants: rows })
  const html = render(templateModalDefinition.body!(c))
  assert.match(html, /name="variants\.v30\.weight"[^>]*value="0,0005"/)
  assert.match(html, /name="variants\.v30\.volume"[^>]*value="0,0012"/)
  const untouched = commands.save!.input(
    variantForm({ 'variants.v30.weight': '0,0005', 'variants.v30.volume': '0,0012' }),
    c,
    {},
  )
  assert.equal(Object.hasOwn(untouched, 'variants'), false, 'nothing typed rewrites no measure')
  // A value with more digits than drawn is kept as long as its field is left as drawn.
  const fine = variantPage(
    {},
    { variants: rows.map((row) => (row.id === 'v30' ? { ...row, volume: '0.00000012' } : row)) },
  )
  const drawn = render(templateModalDefinition.body!(fine)).match(
    /name="variants\.v30\.volume"[^>]*value="([^"]*)"/,
  )?.[1]
  const kept = commands.save!.input(
    variantForm({ 'variants.v30.weight': '0,0005', 'variants.v30.volume': drawn ?? null }),
    fine,
    {},
  )
  assert.equal(Object.hasOwn(kept, 'variants'), false)
  const typed = commands.save!.input(
    variantForm({ 'variants.v30.weight': '0,0005', 'variants.v30.volume': '0,002' }),
    c,
    {},
  ) as { variants: unknown[] }
  assert.deepEqual(typed.variants, [{ id: 'v30', volume: '0.002' }])
})

test('product page: each variant group opens to whoever holds it; the others read', () => {
  // Stock setup only: barcode and HS code are typed, the catalogue's fields and the cost are read.
  const stock = variantPage({ saveVariantSetup: false, setCost: false })
  const html = render(templateModalDefinition.body!(stock))
  for (const field of ['defaultCode', 'weight', 'volume', 'active', 'costPrice'])
    assert.equal(control(html, `variants.v50.${field}`), '', `${field} is read only`)
  assert.match(control(html, 'variants.v50.barcode'), /<input/)
  assert.match(control(html, 'variants.v50.hsCode'), /<input/)
  assert.match(html, /SR-50/, 'the reference still shows')
  const sent = commands.save!.input(
    variantForm({ 'variants.v50.barcode': '8930000000509', 'variants.v50.defaultCode': 'HACK' }),
    stock,
    {},
  ) as { variants: unknown[] }
  assert.deepEqual(sent.variants, [{ id: 'v50', barcode: '8930000000509' }])
  // Without the right to see costs the cost is not on the line at all.
  const blind = render(templateModalDefinition.body!(variantPage({ money: false })))
  assert.doesNotMatch(blind, /variants\.v50\.costPrice/)
  assert.doesNotMatch(blind, /ws\.field\.costPrice/)
  // A page with a packaging grid holds packaging barcodes there, so the line does not repeat them.
  const grid = render(templateModalDefinition.body!(variantPage({}, { packagingGrid: packagingGridData() })))
  assert.doesNotMatch(grid, /variants\.v50\.packaging\./)
})

test('product page: a refusal names the variant field, which opens its line under that field', () => {
  const c = variantPage()
  const refused = {
    ...c,
    fieldError: (name: string) => (name === 'variants.v50.hsCode' ? 'Mã HS gồm 4 đến 10 chữ số.' : null),
  }
  const html = render(templateModalDefinition.body!(refused))
  assert.match(html, /<details[^>]*open[^>]*>[\s\S]*?50 ml/, 'the refused line opens')
  assert.match(html, /id="product-v50-hsCode-error"[^>]*>[\s\S]*?Mã HS gồm 4 đến 10 chữ số/)
})

test('product page: create keeps its id on retry and duplicate opens an unsaved create page', () => {
  const creating = contextOf(data({ record: record({ id: '', defaultVariantId: null }) }), { creating: true })
  const route = templateModalDefinition.context
  assert.ok('route' in route)
  route.route('new', true)
  const first = commands.create!.input(
    form({
      name: 'Toner',
      type: 'goods',
      uomId: 'bottle',
      listPrice: '90000',
      costPrice: '40000',
    }),
    creating,
    {},
  )
  const retry = commands.create!.input(
    form({ name: 'Toner', type: 'goods', uomId: 'bottle', listPrice: '90000' }),
    creating,
    {},
  )
  assert.equal(retry.id, first.id, 'a retry after a refusal addresses the same product')
  assert.equal(first.costPrice, '40000', 'the cost is created with the product, in one command')
  assert.equal(commands.create!.fn, 'product.saveRecord')
  assert.equal(
    commands.create!.created!({ ok: true, id: first.id }),
    first.id,
    'the created id is the template',
  )
  const next = commands.create!.input(form({ name: 'Mask' }), creating, {})
  assert.notEqual(next.id, first.id, 'the next create mints a new id')

  const actions = render(templateModalDefinition.pageActions!(contextOf(data())))
  assert.match(actions, /templates\/new\?duplicate=tpl-1/)
  assert.equal(commands.duplicate, undefined, 'opening a copy has no write command')
  assert.equal(dialogs.duplicate, undefined)
  assert.ok(route.query?.includes('duplicate'))
})

test('product page: a duplicate is created with the source attribute lines and makes its variants (P31)', () => {
  const lines = [
    {
      attributeId: 'size',
      values: [
        { valueId: '30', priceExtra: '0' },
        { valueId: '50', priceExtra: '80000' },
      ],
    },
  ]
  const plain = contextOf(data({ record: record({ id: '', defaultVariantId: null }) }), { creating: true })
  const copy = contextOf(
    data({
      record: record({ id: '', defaultVariantId: null }),
      duplicateSourceId: 'serum',
      duplicateLines: lines,
      duplicateCount: 2,
    }),
    { creating: true },
  )
  const step = commands.create!.also![0]!
  assert.equal(step.fn, 'product.configureAttributes')
  assert.equal(step.when!(plain, form({})), false, 'a plain create configures nothing')
  assert.equal(step.when!(copy, form({})), true)
  const route = templateModalDefinition.context
  assert.ok('route' in route)
  route.route('new', true)
  const created = commands.create!.input(form({ name: 'Serum copy' }), copy, {})
  // The source goes along, so each new variant keeps its HS code (#1663).
  assert.deepEqual(step.input(form({}), copy, {}), {
    templateId: created.id,
    lines,
    duplicateSourceId: 'serum',
  })
  assert.match(render(templateModalDefinition.body!(copy)), /duplicateVariants\{&quot;count&quot;:2\}/)
})

test('product page: archive and image removal ask in a small confirmation; a role without the right is told why', () => {
  const archive = dialogs.archive!
  const c = contextOf(data(), { dialog: { name: 'archive', params: {} } })
  assert.match(render(archive.view(c)), /name="reason"/)
  assert.match(render(archive.view(c)), /required/)
  assert.equal(commands.archive!.input(form({ reason: 'Discontinued' }), c, {}).reason, 'Discontinued')
  assert.equal(archive.confirmation!.variant, 'destructive')
  assert.equal(archive.confirmation!.message(c), 'product_backend.ws.archiveBody')
  assert.equal(archive.confirmation!.disabled!(c), false)
  const denied = contextOf(data({ permissions: { save: true } }), { dialog: { name: 'archive', params: {} } })
  assert.equal(archive.confirmation!.message(denied), 'product_backend.ws.denied')
  assert.equal(archive.confirmation!.disabled!(denied), true)
  const restore = commands.restore!.input(
    form({}),
    contextOf(data({ record: record({ active: false }) })),
    {},
  )
  assert.equal(restore.active, true)
  assert.deepEqual(commands.removeImage!.input(form({ mediaId: 'media-2' }), contextOf(data()), {}), {
    id: 'media-2',
  })
  assert.equal(commands.removeImage!.confirm!(contextOf(data())), 'product_backend.ws.removeImageBody')
  assert.equal(dialogs.configureAttributes, undefined, 'attribute setup now belongs to the page save')
})

test('product page: the rail words each issue and links what is missing to its control', () => {
  const c = contextOf(
    data({
      issues: [
        {
          code: 'belowMinimum',
          tone: 'warning',
          params: { warehouse: 'Kho chính', available: 8, minimum: 12, others: 0 },
        },
        { code: 'belowCost', tone: 'critical' },
        { code: 'variantBarcodes', tone: 'warning', params: { count: 2 } },
      ],
      completeness: {
        score: 60,
        items: [
          { key: 'image', done: false },
          { key: 'description', done: false },
          { key: 'categoryId', done: true },
        ],
      },
    }),
  )
  const html = render(templateModalDefinition.pageAside!(c))
  assert.match(
    html,
    /ws\.issue\.belowMinimumHelp\{&quot;warehouse&quot;:&quot;Kho chính&quot;,&quot;available&quot;:&quot;8&quot;,&quot;minimum&quot;:&quot;12&quot;/,
  )
  assert.doesNotMatch(html, /belowMinimumMore/, 'one warehouse short names it alone')
  const many = render(
    templateModalDefinition.pageAside!(
      contextOf(
        data({
          issues: [
            {
              code: 'belowMinimum',
              tone: 'warning',
              params: { warehouse: 'Kho chính', available: 8, minimum: 12, others: 2 },
            },
          ],
        }),
      ),
    ),
  )
  assert.match(
    many,
    /ws\.issue\.belowMinimumMore\{&quot;count&quot;:2\}/,
    'the other short warehouses are counted',
  )
  assert.match(html, /ws\.issue\.belowCost</)
  assert.match(html, /ws\.issue\.variantBarcodesHelp\{&quot;count&quot;:2/)
  assert.doesNotMatch(html, /variantBarcodesMore/, 'a counted issue has no line for others')
  assert.match(html, /href="#product-image-file"/, 'a missing image points at the picture grid')
  assert.match(html, /href="#product-record-description"/)
  assert.equal(templateModalDefinition.pageAside!(contextOf(data(), { creating: true })), undefined)
})

test('product page: a fact each variant holds points at the variants card, so the list keeps one edge', () => {
  const missing = {
    score: 40,
    items: [
      { key: 'description', done: false },
      { key: 'barcode', done: false },
      { key: 'costPrice', done: false },
    ],
  }
  const withVariants = data({
    hasVariants: true,
    variantSetup: setup(),
    variants: [
      {
        id: 'v30',
        label: '30 ml',
        defaultCode: null,
        barcode: null,
        listPrice: '100000',
        costPrice: null,
        active: true,
      } as never,
    ],
    completeness: missing,
  })
  const rail = render(templateModalDefinition.pageAside!(contextOf(withVariants)))
  assert.match(rail, /href="#product-record-description"/)
  assert.equal([...rail.matchAll(/href="#product-record-variants"/g)].length, 2, 'barcode and cost')
  assert.doesNotMatch(rail, /href="#product-record-(barcode|costPrice)"/)
  // Every entry is the same compact link: none falls back to bare text beside them.
  const section = rail.slice(rail.indexOf('ws.missing'))
  assert.equal([...section.matchAll(/data-ui="action"[^>]*data-size="compact"/g)].length, 3)
  const page = render(templateModalDefinition.body!(contextOf(withVariants)))
  assert.match(
    page,
    /data-ui="surface"[^>]*id="product-record-variants"|id="product-record-variants"[^>]*data-ui="surface"/,
  )
  // Without the right to change variants there is nowhere to send the reader: plain words.
  const reader = render(
    templateModalDefinition.pageAside!(
      contextOf({ ...withVariants, permissions: { ...withVariants.permissions, saveVariantSetup: false } }),
    ),
  )
  assert.doesNotMatch(reader, /href="#product-record-variants"/)
  // A field another group edits is named, not linked: the viewer could not fill it.
  const warehouse = render(
    templateModalDefinition.pageAside!(
      contextOf(
        data({
          completeness: missing,
          permissions: { ...data().permissions, save: false, saveRecord: true, setCost: false },
        }),
      ),
    ),
  )
  assert.doesNotMatch(warehouse, /href="#product-record-(description|costPrice)"/)
  assert.match(warehouse, /href="#product-record-barcode"/)
})

test('product page: a stock figure is not named like the flag that lets a product sell', () => {
  // "Có thể bán" once named both, so the figure read as a yes/no about selling.
  for (const lang of ['vi', 'en'] as const) {
    const words = workspaceMessages[lang]
    for (const key of ['ws.available', 'ws.metricAvailable'] as const)
      assert.notEqual(words[key], words['ws.field.saleOk'], `${lang} ${key}`)
  }
  assert.equal(workspaceMessages.vi['ws.metricAvailable'], 'Tồn kho')
  assert.equal(workspaceMessages.vi['ws.available'], 'Tồn kho')
})

test('product page: the margin slot stays without a cost, and a role without costs sees no money', () => {
  const noCost = render(
    templateModalDefinition.body!(contextOf(data({ margin: null, record: record({ costPrice: null }) }))),
  )
  assert.match(noCost, /ws\.detailNoCost/)
  assert.match(noCost, /href="#product-record-costPrice"/)
  const noMoney = contextOf(
    data({
      margin: null,
      sales: { days: 30, quantity: 4, revenue: null, orders: 3, lastAt: null },
      permissions: { ...data().permissions, money: false },
    }),
  )
  const html = render(templateModalDefinition.body!(noMoney))
  assert.equal(control(html, 'costPrice'), '')
  assert.doesNotMatch(html, /ws\.detailNoCost|ws\.metricMargin/)
  assert.match(html, /ws\.detailSoldQty/)
  assert.match(html, /ws\.noMoney/)
})

test('product page: packagings list their units and barcodes, and add, edit and remove them through dialogs', () => {
  const packed = data({
    permissions: {
      ...data().permissions,
      addPackaging: true,
      removePackaging: true,
      packagingBarcodes: true,
    },
    packagings: [{ id: 'box6', name: 'Hộp 6', quantity: 6, active: true, barcode: '8930000000024' }],
    packagingChoices: [{ value: 'carton', label: 'Thùng 24 · 24 Chai' }],
    links: { ...data().links!, uoms: '/admin/product/uoms' },
  })
  const c = contextOf(packed)
  const html = render(templateModalDefinition.body!(c)).replace(/<!--[\s\S]*?-->/g, '')
  assert.match(
    html,
    /href="\/admin\/product\/uoms"[^>]*>[\s\S]*?ws\.manageUoms/,
    'the units screen is one link away',
  )
  assert.match(html, /data-record-dialog="addPackaging"/)
  assert.match(html, /6 Chai/, 'a packaging counts the product’s unit')
  assert.match(html, /8930000000024/, 'a product without variants shows its packaging barcode')
  assert.match(html, /data-record-dialog="packagingBarcode" data-record-param-id="box6"/)
  assert.match(html, /data-record-dialog="removePackaging" data-record-param-id="box6"/)

  const reader = render(
    templateModalDefinition.body!(
      contextOf({
        ...packed,
        permissions: {
          ...packed.permissions,
          addPackaging: false,
          removePackaging: false,
          packagingBarcodes: false,
        },
      }),
    ),
  )
  assert.doesNotMatch(reader, /data-record-dialog="(addPackaging|packagingBarcode|removePackaging)"/)
  const empty = render(templateModalDefinition.body!(contextOf(data({ packagings: [] }))))
  assert.match(empty, /ws\.noPackagings\{&quot;uom&quot;:&quot;Chai&quot;\}/)

  const adding = contextOf(packed, { dialog: { name: 'addPackaging', params: {} } })
  const dialog = render(dialogs.addPackaging!.view(adding)).replace(/<!--[\s\S]*?-->/g, '')
  assert.match(dialog, /<option value="carton"[^>]*>Thùng 24 · 24 Chai<\/option>/)
  assert.match(dialog, /name="barcode"/, 'a product without variants names the barcode as it adds the unit')
  const submitted = form({ uomId: 'carton', barcode: '8930000000031' })
  assert.deepEqual(commands.addPackaging!.input(submitted, adding, {}), {
    templateId: 'tpl-1',
    uomId: 'carton',
  })
  const barcode = commands.addPackaging!.also![0]!
  assert.equal(barcode.when!(adding, submitted), true)
  assert.deepEqual(barcode.input(submitted, adding, {}), {
    productId: 'tpl-1:default',
    barcodes: [{ uomId: 'carton', barcode: '8930000000031' }],
  })
  assert.equal(barcode.when!(adding, form({ uomId: 'carton', barcode: '' })), false)
  assert.equal(commands.addPackaging!.issueField!('barcodes.0.barcode', submitted, adding), 'barcode')
  assert.match(
    render(dialogs.addPackaging!.view(contextOf({ ...packed, packagingChoices: [] }))),
    /ws\.noPackagingChoice/,
    'with every unit added the dialog says where new units are made',
  )

  const editing = contextOf(packed, { dialog: { name: 'packagingBarcode', params: { id: 'box6' } } })
  assert.match(render(dialogs.packagingBarcode!.view(editing)), /value="8930000000024"/)
  assert.deepEqual(commands.packagingBarcode!.input(form({ barcode: '' }), editing, {}), {
    productId: 'tpl-1:default',
    barcodes: [{ uomId: 'box6', barcode: null }],
  })
  const removing = contextOf(packed, { dialog: { name: 'removePackaging', params: { id: 'box6' } } })
  assert.deepEqual(commands.removePackaging!.input(form({}), removing, {}), {
    templateId: 'tpl-1',
    uomId: 'box6',
  })
})

test('product accounts use searchable relation controls and omit unauthorized edits', () => {
  const accounts = {
    incomeAccountId: null,
    expenseAccountId: null,
    income: { id: 'revenue', label: 'REV · Revenue', from: 'category' },
    purchase: { id: 'purchase', label: 'INV · Goods purchases', from: 'company' },
    incomeOptions: [{ value: 'revenue', label: 'REV · Revenue' }],
    purchaseOptions: [{ value: 'purchase', label: 'INV · Goods purchases' }],
  }
  const editor = contextOf(data({ accounts, permissions: { ...data().permissions, setAccounts: true } }))
  const html = render(templateModalDefinition.body!(editor))
  const configs = [...html.matchAll(/data-island="backend.relation-select" data-props="([^"]+)"/g)].map(
    (match) => JSON.parse(match[1]!.replaceAll('&quot;', '"').replaceAll('&amp;', '&')).config,
  )
  for (const name of ['incomeAccountId', 'expenseAccountId']) {
    const config = configs.find((entry) => entry.name === name)
    assert.ok(config, name)
    assert.equal(config.disabled, false)
    assert.equal(config.options[0].value, '')
    assert.equal(config.manager, undefined, 'local chart options do not offer unauthorized creation')
  }
  const submitted = form({ name: 'Serum', incomeAccountId: 'revenue', expenseAccountId: 'purchase' })
  const saved = commands.save!.input(submitted, editor, {})
  assert.equal(saved.incomeAccountId, 'revenue')
  assert.equal(saved.expenseAccountId, 'purchase')
  const denied = contextOf(data({ accounts }))
  const deniedInput = commands.save!.input(submitted, denied, {})
  assert.equal(Object.hasOwn(deniedInput, 'incomeAccountId'), false)
  assert.equal(Object.hasOwn(deniedInput, 'expenseAccountId'), false)
  const reader = render(templateModalDefinition.body!(contextOf(data({ accounts, permissions: {} }))))
  assert.match(reader, /REV · Revenue/)
  assert.match(reader, /INV · Goods purchases/)
  assert.doesNotMatch(reader, /&quot;name&quot;:&quot;incomeAccountId&quot;/)
})

test('product tags are typed into the field, and a tag manager creates a missing one there', () => {
  const tagConfig = (context: RecordContext<TemplateModalData>) =>
    [
      ...render(templateModalDefinition.body!(context)).matchAll(
        /data-island="backend.relation-select" data-props="([^"]+)"/g,
      ),
    ]
      .map((match) => JSON.parse(match[1]!.replaceAll('&quot;', '"').replaceAll('&amp;', '&')).config)
      .find((entry) => entry.name === 'tagIds')
  // A tenant with no tag yet still offers to create the typed one.
  const manager = contextOf(data({ tags: [], permissions: { ...data().permissions, createTag: true } }))
  const config = tagConfig(manager)
  assert.ok(config, 'the tag field is a relation picker')
  assert.equal(config.presentation, 'tags')
  assert.equal(config.multiple, true)
  assert.equal(config.triggerId, 'product-record-tagIds')
  assert.deepEqual(config.options, [])
  assert.equal(config.manager.saveFunction, 'product.createTag')
  assert.equal(config.manager.listFunction, 'product.listTags')
  assert.deepEqual(config.manager.saveDefaults, { lang: 'vi' })
  assert.deepEqual(config.manager.fields, [
    { name: 'name', label: 'product_backend.ws.tagName', required: true },
  ])
  assert.equal(config.labels.createNamed, 'product_backend.ws.p27.createNamed')
  assert.equal(config.labels.createTitle, 'product_backend.ws.tagCreateTitle')
  assert.match(render(templateModalDefinition.body!(manager)), /product_backend\.ws\.tagsCreateHelp/)
  // A chosen tag, new or not, is posted with the page save.
  assert.deepEqual(commands.save!.input(form({ name: 'Serum', tagIds: 'new-tag' }), manager, {}).tagIds, [
    'new-tag',
  ])
  // Whoever may not create a tag searches the tags there are, with no create command.
  const chooser = tagConfig(contextOf(data({ tags: [{ value: 'hot', label: 'Bán chạy' }] })))
  assert.equal(chooser.presentation, 'tags')
  assert.equal(chooser.manager, undefined)
  assert.deepEqual(chooser.options, [{ value: 'hot', label: 'Bán chạy' }])
})

test('P48 native supplier grid has independent form, cost permission and retained draft', () => {
  const suppliers = {
    revision: 'supplier-rev',
    currency: 'VND',
    money: true,
    editable: true,
    rows: [
      {
        id: 'row',
        partnerId: 'vendor',
        vendor: 'Vendor',
        productId: '',
        productCode: '',
        minQty: '100',
        price: '9007199254740993',
        delay: 5,
      },
    ],
  }
  const c = contextOf(data({ suppliers }))
  const draft = JSON.stringify({
    added: [{ id: 'new', index: 1, values: { productId: '*', price: '-1' } }],
    updated: [],
    removed: [],
    order: null,
    optionLabels: { vendor: 'Vendor' },
  })
  c.draft = (name, fallback = '') => (name === 'supplierChanges' ? draft : fallback)
  const config = supplierGridConfig(c)
  assert.equal(config.carry, draft)
  assert.equal(config.rows[0]!.price, '9007199254740993')
  assert.equal(config.rows[0]!.productId, '*')
  assert.equal(config.reorderable, true)
  assert.equal(config.columns.find((column) => column.key === 'price')!.type, 'text')
  c.fieldError = (name) => (name === 'supplierChanges' ? 'Supplier revision changed' : null)
  const html = render(templateModalDefinition.body!(c))
  assert.match(html.slice(html.indexOf('id="product-supplier-grid-form"')), /Supplier revision changed/u)
  let depth = 0
  for (const tag of html.matchAll(/<\/?form\b[^>]*>/gu)) {
    depth += tag[0].startsWith('</') ? -1 : 1
    assert.ok(depth >= 0 && depth <= 1, 'supplier form must not nest in product form')
  }
  assert.equal(depth, 0)
  assert.match(html, /id="product-supplier-grid-form"/u)
  const input = commands.saveSuppliers!.input(form({ supplierChanges: draft }), c, {})
  assert.equal(input.expectedRevision, suppliers.revision)
  assert.deepEqual(input.changes, {
    added: [{ id: 'new', index: 1, values: { productId: null, price: '-1' } }],
    updated: [],
    removed: [],
    order: null,
  })
  const reader = contextOf(
    data({
      suppliers: {
        ...suppliers,
        money: false,
        editable: false,
        rows: [{ ...suppliers.rows[0]!, price: null }],
      },
    }),
  )
  const readConfig = supplierGridConfig(reader)
  assert.equal(readConfig.readOnly, true)
  assert.equal(readConfig.reorderable, false)
  assert.equal(
    readConfig.columns.some((column) => column.key === 'price'),
    false,
  )
  assert.doesNotMatch(render(templateModalDefinition.body!(reader)), /id="product-supplier-grid-form"/u)
})

test('P58 untouched supplier grid stays clean while a real supplier change still guards navigation', () => {
  const values: Record<string, string> = {},
    initialValues: Record<string, string> = {}
  const state = { values, initialValues, checks: {}, initialChecks: {} }
  const c = contextOf(
    data({ suppliers: { revision: 'rev', currency: 'VND', money: true, editable: true, rows: [] } }),
  )
  c.draft = (key, fallback = '') => {
    initialValues[key] ??= fallback
    return values[key] ?? fallback
  }
  const first = supplierGridConfig(c)
  // This is the native grid's posted value after mounting without edits.
  values.supplierChanges = JSON.stringify({ added: [], updated: [], removed: [], order: null })
  assert.equal(recordDraftHasChanges(state), false)
  values.supplierChanges = JSON.stringify({
    added: [{ id: 'new', index: 0, values: { partnerId: 'supplier' } }],
    updated: [],
    removed: [],
    order: null,
  })
  assert.equal(recordDraftHasChanges(state), true)
  assert.equal(
    supplierGridConfig(c).carry,
    values.supplierChanges,
    'a refused supplier draft survives rerender',
  )
  assert.ok(typeof first.carry === 'string')
  values.supplierChanges = first.carry
  assert.equal(recordDraftHasChanges(state), false, 'undoing the grid change restores the clean baseline')
})

test('P14 policy is a read-only accounting fact independent of account permissions', () => {
  for (const policy of ['order', 'delivery', 'legacy']) {
    const value = Object.assign(data(), { accounts: null, invoicePolicy: policy })
    const html = render(templateModalDefinition.body!(contextOf(value)))
    assert.match(html, /ws.accounting/)
    assert.match(html, /ws.invoicePolicy/)
    assert.match(html, new RegExp(`ws.invoicePolicy.${policy === 'legacy' ? 'unknown' : policy}`))
    assert.doesNotMatch(html, /name="invoicePolicy"/)
    assert.doesNotMatch(html, /ws.accountMapping/)
  }
  const hidden = Object.assign(data(), { accounts: null, invoicePolicy: null })
  assert.doesNotMatch(
    render(templateModalDefinition.body!(contextOf(hidden))),
    /ws.accounting|ws.invoicePolicy/,
  )
})

const packagingGridData = () => ({
  revision: 'rev-1',
  editable: true,
  singleProductId: null,
  legacyOverlap: false,
  rows: [{ id: 'pack-1', productId: '*', uomId: 'box', barcode: '' }],
  units: [{ value: 'box', label: 'Box', active: true, quantity: 12 }],
})
test('P35 packaging grid belongs to the product form, locks shared barcodes and carries refused drafts', () => {
  const c = contextOf(
    data({
      packagingGrid: packagingGridData(),
      variants: [
        {
          id: 'red',
          label: 'Red',
          defaultCode: 'RED',
          barcode: null,
          weight: null,
          volume: null,
          active: true,
          price: '100',
          costPrice: null,
          image: null,
        },
      ],
    }),
  )
  const config = packagingGridConfig(c, 'product-record')
  assert.equal(config.form, 'product-record')
  assert.equal(config.name, 'packagingChanges')
  assert.equal(config.columns.find((col) => col.key === 'barcode')!.lockedBy, '_sharedBarcodeLocked')
  assert.equal(config.rows[0]!._sharedBarcodeLocked, true)
  const variant = config.columns.find((col) => col.key === 'productId')!
  assert.equal(variant.sets!.red!._sharedBarcodeLocked, false)
  assert.equal(variant.sets!['*']!.barcode, '')
  assert.equal(config.carry, JSON.stringify({ added: [], updated: [], removed: [], order: null }))
  const draft = JSON.stringify({
    added: [
      {
        id: 'new',
        index: 1,
        values: { uomId: 'box', productId: 'red', barcode: '123', _sharedBarcodeLocked: false },
      },
    ],
    updated: [],
    removed: [],
    order: null,
    optionLabels: { box: 'Box' },
  })
  c.draft = (name, fallback = '') => (name === 'packagingChanges' ? draft : fallback)
  c.fieldError = (name) => (name === 'packagings' ? 'Invalid packaging barcode' : null)
  assert.equal(packagingGridConfig(c, 'product-record').carry, draft)
  const html = render(templateModalDefinition.body!(c))
  assert.match(html, /Invalid packaging barcode/)
  assert.doesNotMatch(html, /command="savePackagingGrid"/)
  const input = commands.save!.input(form({ packagingChanges: draft }), c, {})
  assert.deepEqual(input.packagings, {
    added: [{ id: 'new', index: 1, values: { uomId: 'box', productId: 'red', barcode: '123' } }],
    updated: [],
    removed: [],
    order: null,
  })
  assert.equal(input.expectedRevisionId, c.data.record.revisionId)
})
test('P35 single SKU hides variant choice; readers and untouched grids omit packaging writes', () => {
  const c = contextOf(data({ packagingGrid: { ...packagingGridData(), singleProductId: 'red' } }))
  const config = packagingGridConfig(c, 'product-record')
  assert.ok(!config.columns.some((col) => col.key === 'productId'))
  assert.equal(config.rows[0]!._sharedBarcodeLocked, false)
  assert.ok(
    !Object.hasOwn(
      commands.save!.input(form({ packagingChanges: String(config.carry) }), c, {}),
      'packagings',
    ),
  )
  c.data.packagingGrid!.editable = false
  assert.equal(packagingGridConfig(c, 'product-record').readOnly, true)
  assert.ok(
    !Object.hasOwn(
      commands.save!.input(form({ packagingChanges: '{"removed":["pack-1"]}' }), c, {}),
      'packagings',
    ),
  )
})

// ── A variant's line: manufacturing, its count ratio, its pictures ─────────────

const variantRows = () => [
  {
    id: 'v30',
    label: '30 ml',
    defaultCode: 'SR-30',
    barcode: null,
    weight: null,
    volume: null,
    active: true,
    price: '250000',
    costPrice: null,
    image: null,
    images: [{ mediaId: 'vm-1', attachmentId: 'va-1', alt: null, primary: true }],
  },
  {
    id: 'v50',
    label: '50 ml',
    defaultCode: 'SR-50',
    barcode: null,
    weight: null,
    volume: null,
    active: true,
    price: '330000',
    costPrice: null,
    image: null,
    images: [],
  },
]
const withVariants = (overrides: Partial<TemplateModalData> = {}) =>
  data({
    hasVariants: true,
    variantSetup: setup(),
    variants: variantRows(),
    permissions: { ...data().permissions, saveRecord: true },
    ...overrides,
  })
const manufacturing = (overrides: Partial<NonNullable<TemplateModalData['variantManufacturing']>> = {}) => ({
  canCreate: true,
  canMakeToOrder: true,
  variants: {
    v30: {
      bom: {
        id: 'bom-30',
        code: 'BOM-SR30',
        version: 2,
        state: 'active' as const,
        quantity: '10',
        toOrder: false,
      },
      listed: false,
    },
    v50: { bom: null, listed: true },
  },
  ...overrides,
})
const counts = (canConfigure = true) => ({
  canConfigure,
  units: [{ value: 'piece', label: 'cái' }],
  variants: {
    v30: {
      id: 'v30',
      enabled: true,
      countUnitId: 'piece',
      pieces: '36',
      productWeight: '9.0000',
      state: 's30',
    },
    v50: { id: 'v50', enabled: false, countUnitId: null, pieces: '36', productWeight: '9', state: 's50' },
  },
})
/** The disclosure of one variant's line, from its summary label to the next line. */
const line = (html: string, label: string) => {
  const found = new RegExp(`<span data-ui="disclosure-label">(?:<!--k\\[-->)?${label}`).exec(html)
  if (!found) return ''
  const start = found.index
  const open = html.lastIndexOf('<details', start)
  return html.slice(open, html.indexOf('</details>', start) + 10)
}

test('product page: each variant line shows its bill of materials, linked by its own id, or that it has none', () => {
  const html = render(
    templateModalDefinition.body!(contextOf(withVariants({ variantManufacturing: manufacturing() }))),
  )
  const made = line(html, '30 ml')
  assert.match(made, /product_backend\.ws\.mfg\.title/)
  assert.match(made, /href="\/admin\/manufacturing\/boms\/bom-30" target="_blank"/)
  assert.match(
    made,
    /ws\.mfg\.bomVersion\{&quot;code&quot;:&quot;BOM-SR30&quot;,&quot;version&quot;:&quot;2&quot;\}/,
  )
  assert.match(made, /ws\.mfg\.state\.active/, 'its state reads on the closed line and in the section')
  assert.match(made, /10 Chai/, 'the batch is in the product unit')
  const bare = line(html, '50 ml')
  assert.doesNotMatch(bare, /data-ui="empty"|ws\.mfg\.emptyTitle/, 'no large empty state')
  assert.match(bare, /href="\/admin\/manufacturing\/boms\/new\?productId=v50"/)
  assert.match(bare, /name="makeToOrder\.v50"[^>]*checked/, 'a listed variant is made to order')
  assert.doesNotMatch(
    html,
    /data-ui="surface-title"[^<]*<span[^>]*>product_backend\.ws\.mfg\.title/,
    'no template-level manufacturing card',
  )
  // A reader who may not create one is told who does.
  const reading = render(
    templateModalDefinition.body!(
      contextOf(
        withVariants({ variantManufacturing: manufacturing({ canCreate: false, canMakeToOrder: false }) }),
      ),
    ),
  )
  assert.doesNotMatch(line(reading, '50 ml'), /boms\/new/, 'a reader gets no create link')
  assert.doesNotMatch(reading, /boms\/new/)
  assert.doesNotMatch(reading, /name="makeToOrder\.v50"/, 'the switch is only for who may change the list')
  // Without manufacturing or its read, the line has no manufacturing at all, and no error.
  const none = render(templateModalDefinition.body!(contextOf(withVariants())))
  assert.doesNotMatch(none, /ws\.mfg\./)
})

test('product page: a bill of materials that makes to order locks the switch and says where to change it', () => {
  const byBom = manufacturing({
    variants: {
      v30: {
        bom: {
          id: 'bom-30',
          code: 'BOM-SR30',
          version: 2,
          state: 'active' as const,
          quantity: '10',
          toOrder: true,
        },
        listed: false,
      },
      v50: { bom: null, listed: false },
    },
  })
  const c = contextOf(withVariants({ variantManufacturing: byBom }))
  const made = line(render(templateModalDefinition.body!(c)), '30 ml')
  assert.doesNotMatch(made, /name="makeToOrder\.v30"/)
  assert.match(made, /ws\.mfg\.toOrderByBom\{&quot;code&quot;:&quot;BOM-SR30&quot;\}/)
  assert.match(made, /ws\.mfg\.yes/)
  // Turning v50 on adds it to the list; v30, decided by its bill of materials, is never sent.
  // It goes with the page's own save, in its transaction: no step runs after it.
  assert.equal(
    commands.save!.also?.some((entry) => entry.fn === 'manufacturing.saveMakeToOrder') ?? false,
    false,
  )
  const save = (data: FormData, ctx = c) => commands.save!.input(data, ctx, {}) as Record<string, unknown>
  const on = form({ name: 'Serum', 'makeToOrder.v50.__drawn': '1', 'makeToOrder.v50': 'true' })
  assert.deepEqual(save(on).makeToOrder, { added: ['v50'], removed: [] })
  const unchanged = form({ name: 'Serum', 'makeToOrder.v50.__drawn': '1' })
  assert.equal(Object.hasOwn(save(unchanged), 'makeToOrder'), false)
  const listed = contextOf(withVariants({ variantManufacturing: manufacturing() }))
  assert.deepEqual(save(form({ name: 'Serum', 'makeToOrder.v50.__drawn': '1' }), listed).makeToOrder, {
    added: [],
    removed: ['v50'],
  })
  assert.equal(
    Object.hasOwn(save(form({ name: 'Serum' }), listed), 'makeToOrder'),
    false,
    'a line not drawn changes nothing',
  )
})

test('product page: the counting unit is a picker that empties to "not counted" and creates a unit only for whoever may', () => {
  const unitOf = (html: string, id: string) =>
    relationConfigs(line(html, id === 'v30' ? '30 ml' : '50 ml')).find(
      (config) => config.name === `variantCount.${id}.unit`,
    )!
  const creator = contextOf(
    withVariants({
      countSetup: counts(),
      permissions: { ...withVariants().permissions, listUoms: true, createUom: true },
    }),
  )
  const html = render(templateModalDefinition.body!(creator))
  assert.equal(control(html, 'variantCount.v30.unit'), '', 'no bare select stands for the counting unit')
  const counted = unitOf(html, 'v30')
  assert.equal(counted.triggerId, 'product-v30-count-unit', 'the field label names the picker')
  assert.equal(counted.required, undefined, 'the counting unit may stay empty')
  assert.deepEqual(
    counted.options,
    [
      { value: '', label: 'product_backend.ws.count.none' },
      { value: 'piece', label: 'cái' },
    ],
    'only the units the count read offers, after the choice that empties it',
  )
  assert.equal(counted.labels.choose, 'product_backend.ws.count.none', 'an empty picker reads "Not counted"')
  assert.equal(counted.manager.listFunction, 'uom.listUnits')
  assert.deepEqual(counted.manager.excludeIds, ['bottle'], "the product's own unit never counts it")
  assert.equal(
    counted.manager.saveFunction,
    'uom.createUnit',
    'the unit picker of the product creates as it does',
  )
  assert.equal(counted.manager.editable, false, 'a unit that exists changes on the units screen: no Edit')
  assert.deepEqual(counted.manager.saveDefaults, { lang: 'vi' })
  assert.deepEqual(
    counted.manager.fields.map((field: { name: string; required: boolean }) => [field.name, field.required]),
    [['name', true]],
  )
  assert.equal(counted.labels.createTitle, 'product_backend.ws.count.unitCreateTitle')
  assert.equal(counted.labels.createNamed, 'product_backend.ws.p27.createNamed')
  assert.match(html, /product_backend\.ws\.count\.createHelp/)
  assert.equal(unitOf(html, 'v50').value, null, 'a variant not counted holds no unit')
  // Choosing "Not counted" posts an empty unit: with the other two empty, counting turns off.
  const off = commands.save!.input(
    form({
      'variantCount.v30.pieces': '',
      'variantCount.v30.unit': '',
      'variantCount.v30.weight': '',
      'variantCount.v50.pieces': '',
      'variantCount.v50.unit': '',
      'variantCount.v50.weight': '',
    }),
    creator,
    {},
  )
  assert.deepEqual(off.variantCounts, [
    { productId: 'v30', pieces: null, countUnitId: null, weight: null, expectedState: 's30' },
  ])
  // Without the unit configuration the picker only chooses; without the unit list it is local.
  const chooser = unitOf(
    render(
      templateModalDefinition.body!(
        contextOf(
          withVariants({
            countSetup: counts(),
            permissions: { ...withVariants().permissions, listUoms: true },
          }),
        ),
      ),
    ),
    'v30',
  )
  assert.equal(chooser.manager.listFunction, 'uom.listUnits')
  assert.equal(chooser.manager.saveFunction, undefined)
  assert.equal(chooser.manager.fields, undefined)
  const plain = render(templateModalDefinition.body!(contextOf(withVariants({ countSetup: counts() }))))
  assert.equal(unitOf(plain, 'v30').manager, undefined)
  assert.doesNotMatch(plain, /ws\.count\.createHelp/)
  assert.match(plain, /ws\.count\.help/)
})

test('product page: a count ratio is typed on the variant line and only a changed one is sent', () => {
  const c = contextOf(withVariants({ countSetup: counts() }))
  const html = render(templateModalDefinition.body!(c))
  const counted = line(html, '30 ml')
  assert.match(counted, /name="variantCount\.v30\.pieces"[^>]*value="36"/)
  const unitPicker = relationConfigs(counted).find((config) => config.name === 'variantCount.v30.unit')!
  assert.equal(unitPicker.value, 'piece', 'the counting unit is a picker holding the saved unit')
  assert.match(
    counted,
    /name="variantCount\.v30\.weight"[^>]*value="9"/,
    'the weight reads in Vietnamese decimals',
  )
  assert.match(counted, /ws\.count\.help/)
  const off = line(html, '50 ml')
  assert.match(
    off,
    /name="variantCount\.v50\.pieces"[^>]*value=""/,
    'a variant not counted shows three empty fields',
  )
  const same = form({
    'variantCount.v30.pieces': '36',
    'variantCount.v30.unit': 'piece',
    'variantCount.v30.weight': '9',
    'variantCount.v50.pieces': '',
    'variantCount.v50.unit': '',
    'variantCount.v50.weight': '',
  })
  assert.equal(Object.hasOwn(commands.save!.input(same, c, {}), 'variantCounts'), false)
  const typed = form({
    'variantCount.v30.pieces': '36',
    'variantCount.v30.unit': 'piece',
    'variantCount.v30.weight': '9',
    'variantCount.v50.pieces': '12',
    'variantCount.v50.unit': 'piece',
    'variantCount.v50.weight': '2,5',
  })
  assert.deepEqual(commands.save!.input(typed, c, {}).variantCounts, [
    { productId: 'v50', pieces: '12', countUnitId: 'piece', weight: '2.5', expectedState: 's50' },
  ])
  // Who may not change it reads the ratio aloud, and sends nothing.
  const reader = contextOf(withVariants({ countSetup: counts(false) }))
  const read = render(templateModalDefinition.body!(reader))
  assert.doesNotMatch(read, /name="variantCount\./)
  assert.match(line(read, '30 ml'), /36 cái = 9 Chai/)
  assert.equal(Object.hasOwn(commands.save!.input(typed, reader, {}), 'variantCounts'), false)
})

test('product page: a refused count opens its closed variant line on the refused field', () => {
  const c = {
    ...contextOf(withVariants({ countSetup: counts() })),
    fieldError: (name: string) =>
      name === 'variantCount.v50.unit' ? 'ketviet_manufacturing.error.countIncomplete' : null,
  }
  const html = render(templateModalDefinition.body!(c))
  assert.match(line(html, '50 ml'), /^<details[^>]*\bopen\b/)
  assert.doesNotMatch(line(html, '30 ml'), /^<details[^>]*\bopen\b/)
  const refused = relationConfigs(line(html, '50 ml')).find(
    (config) => config.name === 'variantCount.v50.unit',
  )!
  assert.equal(refused.invalid, true, 'the refused unit picker is marked invalid')
  assert.equal(refused.describedBy, 'product-v50-count-unit-error', 'and names its error')
})

test('product page: a variant picture grid uploads to the variant through its own form', () => {
  const c = contextOf(withVariants())
  const html = render(templateModalDefinition.body!(c))
  const first = line(html, '30 ml')
  assert.match(first, /<input[^>]*name="variantImage"[^>]*form="product-variant-image-v30"/)
  assert.match(first, /data-picture-id="vm-1"/)
  assert.match(
    html,
    /<form[^>]*data-record-dropzone=""[^>]*id="product-variant-image-v30"[\s\S]*?name="productId" value="v30"/,
  )
  const input = commands.addVariantImage!.input(form({ productId: 'v30' }), c, {
    variantImage: { id: 'att-9', name: 'front.png' },
  })
  assert.deepEqual(input, {
    id: 'att-9',
    attachmentId: 'att-9',
    productId: 'v30',
    alt: 'front.png',
    primary: true,
  })
  assert.deepEqual(commands.addVariantImage!.upload!.variantImage!(form({ productId: 'v30' }), c), {
    resModel: 'product.Product',
    resId: 'v30',
    resField: 'media',
    public: 'false',
  })
})

test('product page: a variant picture grid reorders the variant through its own form', () => {
  const c = contextOf(withVariants({ permissions: { ...withVariants().permissions, reorderImage: true } }))
  const html = render(templateModalDefinition.body!(c))
  assert.match(
    html,
    /<form[^>]*id="product-variant-image-v30-reorder"[\s\S]*?name="productId" value="v30"[\s\S]*?name="ids" value=""/,
  )
  assert.doesNotMatch(render(templateModalDefinition.body!(contextOf(withVariants()))), /-reorder"/)
  assert.equal(commands.reorderVariantImages!.fn, 'product_media.reorderMedia')
  assert.deepEqual(
    commands.reorderVariantImages!.input(form({ productId: 'v30', ids: '["vm-2","vm-1"]' }), c, {}),
    { productId: 'v30', ids: ['vm-2', 'vm-1'] },
  )
})

test('product page: a product without attributes has one line, for its default variant, when it has facts', () => {
  const facts = {
    canCreate: false,
    canMakeToOrder: true,
    variants: { 'tpl-1:default': { bom: null, listed: false } },
  }
  const c = contextOf(
    data({ permissions: { ...data().permissions, saveRecord: true }, variantManufacturing: facts }),
  )
  const html = render(templateModalDefinition.body!(c))
  const single = line(html, 'Serum')
  assert.doesNotMatch(single, /data-ui="empty"|ws\.mfg\.emptyTitle/)
  assert.match(single, /name="makeToOrder\.tpl-1:default"/)
  assert.match(
    html,
    /name="makeToOrder\.tpl-1:default\.__drawn" value="1"/,
    'the page form says the switch is drawn',
  )
  assert.doesNotMatch(html, /ws\.noVariants</, 'the line takes the place of the empty state')
  const on = form({
    name: 'Serum',
    'makeToOrder.tpl-1:default.__drawn': '1',
    'makeToOrder.tpl-1:default': 'true',
  })
  assert.deepEqual((commands.save!.input(on, c, {}) as Record<string, unknown>).makeToOrder, {
    added: ['tpl-1:default'],
    removed: [],
  })
  // Without facts for it there is no line, and the empty state stays.
  const plain = render(templateModalDefinition.body!(contextOf(data())))
  assert.doesNotMatch(plain, /data-ui="disclosure-label">(?:<!--k\[-->)?Serum/)
})

test('product page: the unit is a picker that creates a missing unit only for whoever may create one', () => {
  const creator = contextOf(
    data({ uomLocked: false, permissions: { ...data().permissions, listUoms: true, createUom: true } }),
    { creating: true },
  )
  const html = render(templateModalDefinition.body!(creator))
  assert.equal(control(html, 'uomId'), '', 'no bare select stands for the unit')
  const config = uomConfig(html)!
  assert.equal(config.required, true)
  assert.equal(config.triggerId, 'product-record-uomId', 'the field label names the picker')
  assert.deepEqual(
    config.options,
    [
      { value: 'bottle', label: 'Chai' },
      { value: 'box6', label: 'Hộp 6', description: '6 Chai' },
    ],
    'a unit is labelled by its name, as the server search labels it, so typing it finds it',
  )
  assert.equal(config.manager.listFunction, 'uom.listUnits')
  assert.equal(config.manager.saveFunction, 'uom.createUnit', 'the picker writer keeps conversions')
  assert.equal(config.manager.editable, false, 'a unit that exists changes on the units screen: no Edit')
  assert.deepEqual(config.manager.saveDefaults, { lang: 'vi' }, 'a refusal reads in the page language')
  assert.deepEqual(
    config.manager.fields.map((field: { name: string; required: boolean }) => [field.name, field.required]),
    [['name', true]],
  )
  assert.equal(config.labels.createNamed, 'product_backend.ws.p27.createNamed')
  assert.equal(config.labels.createTitle, 'product_backend.ws.uomCreateTitle')
  assert.match(config.describedBy, /product-record-uomId-help/)
  assert.match(html, /product_backend\.ws\.uomCreateHelp/)
  // A tenant with no unit yet still gets a picker that can create the first one.
  const empty = uomConfig(
    render(
      templateModalDefinition.body!(
        contextOf(
          data({
            uoms: [],
            uomLocked: false,
            permissions: { ...data().permissions, listUoms: true, createUom: true },
          }),
          { creating: true },
        ),
      ),
    ),
  )!
  assert.deepEqual(empty.options, [])
  assert.equal(empty.manager.saveFunction, 'uom.createUnit')
  // Without the unit configuration the picker only chooses; the server refuses the save anyway.
  const chooser = uomConfig(
    render(
      templateModalDefinition.body!(
        contextOf(data({ uomLocked: false, permissions: { ...data().permissions, listUoms: true } }), {
          creating: true,
        }),
      ),
    ),
  )!
  assert.equal(chooser.manager.listFunction, 'uom.listUnits')
  assert.equal(chooser.manager.saveFunction, undefined)
  assert.equal(chooser.manager.fields, undefined)
  // Without the unit list, the primed units are a local autocomplete.
  const local = uomConfig(
    render(templateModalDefinition.body!(contextOf(data({ uomLocked: false }), { creating: true }))),
  )!
  assert.equal(local.manager, undefined)
  // The chosen unit is what the create command sends.
  const input = commands.create!.input!(
    form({ name: 'Serum', type: 'goods', uomId: 'box6' }),
    creator,
    {},
  ) as Record<string, unknown>
  assert.equal(input.uomId, 'box6')
})
