// The variant page's Media tab, rendered: the module's picture grid (product_backend/screens/
// picture-grid.tsx), as on the template page, with the forms its commands run through only for
// who may use them. The read behind it is product-variant-page-http.test.ts.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderToString } from '@ketvietlab/ketjs-view'
import type { TemplateResult } from '@ketvietlab/ketjs-view'
import { variantPageDefinition } from '../packages/ketsuite/src/modules/product_backend/screens/variant/page.tsx'
import type {
  VariantMedia,
  VariantPageData,
} from '../packages/ketsuite/src/modules/product_backend/screens/variant/types.ts'
import { VARIANT_MESSAGE_KEYS } from '../packages/ketsuite/src/modules/product_backend/screens/variant/words.ts'
import type { RecordContext } from '../packages/ketsuite/src/ui/client/record-runtime.tsx'

const definition = variantPageDefinition({ templateId: 'tpl', id: 'sku', lang: 'vi' })
const mediaTab = definition.tabs!.find((tab) => tab.id === 'media')!

const images = [
  { mediaId: 'media-1', attachmentId: 'att-1', alt: null, primary: true },
  { mediaId: 'media-2', attachmentId: 'att-2', alt: 'Back', primary: false },
]

const data = (media: VariantMedia | null, active = true): VariantPageData => ({
  record: { id: 'sku', templateId: 'tpl', name: 'Áo đỏ', active },
  templateName: 'Áo',
  lang: 'vi',
  unitPicker: {} as VariantPageData['unitPicker'],
  media,
  mediaExtension: [{ id: 'channel', island: 'channel.variant-media' }],
  collaboration: [],
})

const asked = new Set<string>()
const contextOf = (pageData: VariantPageData): RecordContext<VariantPageData> => ({
  kind: 'product.variant',
  id: 'sku',
  creating: false,
  tab: 'media',
  data: pageData,
  t: (key, params) => {
    asked.add(key)
    return params ? `${key}${JSON.stringify(params)}` : key
  },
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

const render = (pageData: VariantPageData): string => {
  const context = contextOf(pageData)
  assert.notEqual(mediaTab.visible?.(context), false, 'the tab is shown with pictures to show')
  return renderToString(mediaTab.view(context) as TemplateResult)
}

test('variant page: pictures are the picture grid, adding and removing through forms of their own', () => {
  const html = render(data({ images, adds: true, removes: true, reorders: true }))
  const grid = html.match(/data-ui="picture-grid"[\s\S]*?<\/ul>/)?.[0] ?? ''
  assert.ok(grid, 'the tab holds a picture grid')
  assert.doesNotMatch(html, /data-ui="media"/, 'the server-rendered media panel is gone')
  assert.match(grid, /data-picture-id="media-1"/)
  assert.match(grid, /data-picture-id="media-2"/)
  assert.match(
    html,
    /<input[^>]*id="product-variant-image-file"[^>]*name="image"[^>]*form="product-variant-image-add"/,
  )
  assert.match(html, /<form[^>]*data-record-dropzone=""[^>]*id="product-variant-image-add"/)
  assert.match(html, /<form[^>]*id="product-variant-image-remove"[\s\S]*?name="mediaId"/)
  assert.match(html, /data-picture-action="remove">(?:<!--k\[-->)*<button(?![^>]*disabled)/)
  // Other modules' islands still sit under the pictures.
  assert.match(html, /data-island="channel\.variant-media"[^>]*data-props="[^"]*sku/)
})

test('variant page: who may only look, and an archived variant, get the pictures without add or remove', () => {
  for (const [label, pageData] of [
    ['viewer', data({ images, adds: false, removes: false, reorders: false })],
    ['archived', data({ images, adds: true, removes: true, reorders: true }, false)],
  ] as const) {
    const html = render(pageData)
    assert.match(html, /data-picture-id="media-1"/, label)
    assert.doesNotMatch(html, /data-ui="picture-grid-add"/, label)
    assert.doesNotMatch(html, /id="product-variant-image-add"/, label)
    assert.doesNotMatch(html, /id="product-variant-image-remove"/, label)
    assert.doesNotMatch(html, /data-picture-action="remove"/, label)
    // The preview still opens: the picture actions are not locked.
    assert.match(html, /data-picture-action="preview">(?:<!--k\[-->)*<button(?![^>]*disabled)/, label)
  }
  // With nothing to show and nothing to add, the tab says so instead of an empty grid.
  const empty = render(data({ images: [], adds: false, removes: false, reorders: false }))
  assert.doesNotMatch(empty, /data-ui="picture-grid"/)
  assert.match(empty, /product_backend\.media\.empty/)
  // Who may not see pictures has no Media tab at all.
  assert.equal(mediaTab.visible?.(contextOf(data(null))), false)
})

test('variant page: the picture commands upload to the variant and ask before removing', () => {
  const context = contextOf(data({ images, adds: true, removes: true, reorders: true }))
  const add = definition.commands!.addImage!
  assert.equal(add.fn, 'product_media.attachMedia')
  assert.deepEqual(add.upload!.image!(new FormData(), context), {
    resModel: 'product.Product',
    resId: 'sku',
    resField: 'media',
    public: 'false',
  })
  assert.deepEqual(add.input(new FormData(), context, { image: { id: 'att-9', name: 'Front' } }), {
    id: 'att-9',
    attachmentId: 'att-9',
    productId: 'sku',
    alt: 'Front',
    primary: true,
  })
  const remove = definition.commands!.removeImage!
  assert.equal(remove.fn, 'product_media.removeMedia')
  assert.equal(remove.confirm?.(context), 'product_backend.ws.removeImageBody')
  const form = new FormData()
  form.set('mediaId', 'media-2')
  assert.deepEqual(remove.input(form, context, {}), { id: 'media-2' })
})

test('variant page: Move handles save a new order through a form of their own', () => {
  const html = render(data({ images, adds: true, removes: true, reorders: true }))
  assert.match(
    html,
    /data-picture-action="move">(?:<!--k\[-->)*<button(?![^>]*disabled)[^>]*aria-label="product_backend\.ws\.picture\.move Back"/,
  )
  assert.match(html, /<form[^>]*id="product-variant-image-add-reorder"[\s\S]*?name="ids" value=""/)
  // Whoever may not reorder, and an archived variant, keep the order as it is.
  for (const [label, pageData] of [
    ['remover', data({ images, adds: true, removes: true, reorders: false })],
    ['archived', data({ images, adds: true, removes: true, reorders: true }, false)],
  ] as const) {
    const other = render(pageData)
    assert.doesNotMatch(other, /data-picture-action="move"/, label)
    assert.doesNotMatch(other, /id="product-variant-image-add-reorder"/, label)
  }
  const reorder = definition.commands!.reorderImages!
  assert.equal(reorder.fn, 'product_media.reorderMedia')
  const context = contextOf(data({ images, adds: true, removes: true, reorders: true }))
  const form = new FormData()
  form.set('ids', JSON.stringify(['media-2', 'media-1']))
  assert.deepEqual(reorder.input(form, context, {}), { productId: 'sku', ids: ['media-2', 'media-1'] })
  // A hand-made post that is not a list sends no ids, which the function refuses.
  form.set('ids', '{"media-1":0')
  assert.deepEqual(reorder.input(form, context, {}), { productId: 'sku', ids: [] })
})

test('variant page: the context sends every word the Media tab asks for', () => {
  asked.clear()
  render(data({ images, adds: true, removes: true, reorders: true }))
  render(data({ images: [], adds: false, removes: false, reorders: false }))
  const context = contextOf(data({ images, adds: true, removes: true, reorders: true }))
  definition.commands!.removeImage!.confirm?.(context)
  const sent = new Set<string>(VARIANT_MESSAGE_KEYS)
  const missing = [...asked].filter((key) => key.startsWith('product_backend.') && !sent.has(key))
  assert.deepEqual(missing, [])
})
