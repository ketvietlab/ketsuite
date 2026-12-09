import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import type { Translator } from '@ketvietlab/ketjs'
import { renderToString, type TemplateResult } from '@ketvietlab/ketjs-view'
import { ReorderList, HOOKS } from 'faifo-design'
import { validateForm } from '@ketvietlab/ketjs-view'
import { attributeModalDefinition as definition } from '../packages/ketsuite/src/modules/product_backend/screens/attributes/modal.tsx'
import {
  ATTRIBUTE_DISPLAY_TYPES,
  ATTRIBUTE_VARIANT_POLICIES,
  attributeForm,
} from '../packages/ketsuite/src/modules/product_backend/screens/attributes/form.ts'
import type { AttributeModalData } from '../packages/ketsuite/src/modules/product_backend/screens/attributes/types.ts'
import { ATTRIBUTE_RECORD_LABELS } from '../packages/ketsuite/src/modules/product_backend/screens/attributes/labels.ts'
import { RECORD_LABELS } from '../packages/ketsuite/src/ui/client/record-runtime.tsx'
import type { RecordContext } from '../packages/ketsuite/src/ui/client/record-runtime.tsx'

const translate = ((key: string) => key) as Translator
translate.locale = 'en'
translate.has = () => true
translate.resolves = translate.has
const data: AttributeModalData = {
  record: {
    id: 'material',
    name: 'Material',
    displayType: 'color',
    createVariant: 'always',
    sequence: 8,
    values: [
      { id: 'linen', name: 'Linen', sequence: 1, htmlColor: '#abcdef' },
      {
        id: 'cotton',
        name: 'Cotton',
        sequence: 2,
        htmlColor: '#123456',
        defaultPriceExtra: '15000',
      },
    ],
  },
  permissions: { save: true },
  lang: 'en',
}
const context = (
  options: {
    draft?: Record<string, string>
    order?: string[]
    errors?: Record<string, string>
    save?: boolean
  } = {},
): RecordContext<AttributeModalData> => ({
  id: 'material',
  kind: 'product.attribute',
  creating: false,
  tab: '',
  data: { ...data, permissions: { save: options.save !== false } },
  t: (key) => key,
  outcome: () => null,
  fieldError: (name) => options.errors?.[name] ?? null,
  draft: (name, fallback = '') => options.draft?.[name] ?? fallback,
  draftChecked: (_name, _value, fallback = false) => fallback,
  busy: false,
  dialog: null,
  href: () => '',
  state: (key, fallback = '') =>
    key === 'attributeValuesOrder' && options.order ? JSON.stringify(options.order) : fallback,
})
const body = (c = context()) => renderToString(definition.body!(c) as TemplateResult)

test('the save command declares the form schema and keeps every key it sends', () => {
  assert.equal(definition.commands!.save!.form, attributeForm)
  const c = context()
  const form = new FormData()
  form.set('name', '  Material  ')
  const input = definition.commands!.save!.input!(form, c, {}) as Record<string, unknown>
  const checked = validateForm(attributeForm, input)
  assert.equal(checked.valid, true)
  assert.deepEqual(Object.keys(checked.values).sort(), Object.keys(input).sort())
  assert.deepEqual(checked.values.values, input.values)
  assert.equal(checked.values.name, 'Material')
})

test('the form schema refuses a blank name and values outside the lists, and accepts each listed one', () => {
  const base = {
    id: 'a',
    name: 'Colour',
    displayType: 'pills',
    createVariant: 'always',
    sequence: 10,
    values: [],
  }
  assert.equal(validateForm(attributeForm, base).valid, true)
  for (const displayType of ATTRIBUTE_DISPLAY_TYPES)
    assert.equal(validateForm(attributeForm, { ...base, displayType }).valid, true, displayType)
  for (const createVariant of ATTRIBUTE_VARIANT_POLICIES)
    assert.equal(validateForm(attributeForm, { ...base, createVariant }).valid, true, createVariant)
  const blank = validateForm(attributeForm, { ...base, name: '   ' })
  assert.equal(blank.valid, false)
  assert.equal(blank.issues[0]?.field, 'name')
  assert.equal(validateForm(attributeForm, { ...base, displayType: 'bogus' }).valid, false)
  assert.equal(validateForm(attributeForm, { ...base, createVariant: 'bogus' }).valid, false)
})

test('attribute editor is one untabbed form with one atomic Save and no false dirty on untouched color values', () => {
  assert.equal(definition.tabs, undefined)
  assert.equal(definition.commands!.save!.fn, 'product.saveAttributeDraft')
  assert.equal(definition.commands!.save!.also, undefined)
  assert.equal(definition.commands!.save!.after, 'close')
  const html = body()
  assert.equal(html.match(/<form /g)?.length, 1)
  assert.doesNotMatch(html, /data-record-dirty="true"/)
  assert.match(
    html,
    /type="color"[^>]*name="attributeValue.linen.htmlColor"|name="attributeValue.linen.htmlColor"[^>]*type="color"/,
  )
  const footer = renderToString(definition.actions!(context()) as TemplateResult)
  assert.equal(footer.match(/type="submit"/g)?.length, 1)
  assert.match(footer, /form="product-attribute-draft"/)
})

test('stable value fields retain names and colors after reorder and refusal; command saves ordered whole draft', () => {
  const c = context({
    order: ['cotton', 'linen'],
    draft: {
      name: 'Textile',
      'attributeValue.cotton.name': 'Cotton edited',
      'attributeValue.linen.name': 'Linen edited',
    },
    errors: { 'attributeValue.cotton.name': 'Duplicate value' },
  })
  const html = body(c)
  assert.match(html, /data-record-dirty="true"/)
  assert.ok(html.indexOf('data-reorder-id="cotton"') < html.indexOf('data-reorder-id="linen"'))
  assert.match(html, /Cotton edited/)
  assert.match(html, /Linen edited/)
  assert.match(html, /Duplicate value/)
  const form = new FormData()
  form.set('name', 'Textile')
  form.set('displayType', 'color')
  form.set('createVariant', 'always')
  form.set('attributeValue.cotton.htmlColor', '#123456')
  form.set('attributeValue.linen.htmlColor', '#abcdef')
  const payload = definition.commands!.save!.input(form, c, {})
  // A default extra the form did not post keeps the saved one (P11), never a reset to zero.
  assert.deepEqual(payload.values, [
    {
      id: 'cotton',
      name: 'Cotton edited',
      htmlColor: '#123456',
      defaultPriceExtra: '15000',
      sequence: 0,
    },
    {
      id: 'linen',
      name: 'Linen edited',
      htmlColor: '#abcdef',
      defaultPriceExtra: '0',
      sequence: 1,
    },
  ])
  assert.equal(payload.name, 'Textile')
  form.set('attributeValuesOrder', JSON.stringify(['cotton', 'linen']))
  const map = definition.commands!.save!.issueField!
  assert.equal(
    map('values.0.name', form, context({ order: ['linen', 'cotton'] })),
    'attributeValue.cotton.name',
  )
  assert.equal(map('values.1.htmlColor', form, c), 'attributeValue.linen.htmlColor')
  assert.equal(map('values', form, c), 'attributeValuesOrder')
})

test('removing values and previously typed top fields remain dirty through view changes', () => {
  assert.match(body(context({ order: ['cotton'] })), /data-record-dirty="true"/)
  assert.match(body(context({ draft: { name: 'Changed' } })), /data-record-dirty="true"/)
  const runtime = readFileSync('packages/ketsuite/src/ui/client/record-runtime.tsx', 'utf8')
  assert.match(runtime, /layer.querySelector\('\[data-record-dirty="true"\]'\)/)
  assert.match(runtime, /\['relation-native', 'reorder-list-value'\]/)
  assert.match(runtime, /keepAllDrafts\(\)[\s\S]*?viewState.set/)
})

test('read-only attribute has disabled value controls and no Save command button', () => {
  const c = context({ save: false })
  const html = body(c)
  assert.match(html, /name="attributeValue.linen.name"[^>]*disabled/)
  assert.doesNotMatch(renderToString(definition.actions!(c) as TemplateResult), /type="submit"/)
})

test('ReorderList exports its semantic and CSS contract, including native order and accessible alternatives to drag', () => {
  const html = renderToString(
    <ReorderList
      id="test"
      name="order"
      label="Values"
      labels={{
        add: 'Add',
        remove: 'Remove',
        up: 'Up',
        down: 'Down',
        drag: 'Drag',
        empty: 'Empty',
      }}
      items={[
        { id: 'a', content: 'Alpha' },
        { id: 'b', content: 'Beta' },
      ]}
    />,
  )
  assert.match(html, /<ol data-ui="reorder-list-rows" aria-label="Values"/)
  assert.match(html, /data-ui="reorder-list-value" type="hidden" name="order"/)
  assert.match(html, /data-reorder-action="up"/)
  assert.match(html, /data-reorder-action="down"/)
  assert.match(html, /draggable/)
  for (const hook of [
    'reorder-list',
    'reorder-list-value',
    'reorder-list-rows',
    'reorder-list-row',
    'reorder-list-content',
    'reorder-list-controls',
  ]) {
    assert.ok(HOOKS.includes(hook))
    assert.ok(
      readFileSync('node_modules/faifo-design/dist/interactions/reorder-list/styles.css', 'utf8').includes(
        `[data-ui="${hook}"]`,
      ),
    )
  }
  assert.match(
    readFileSync('node_modules/faifo-design/dist/interactions/reorder-list/index.js', 'utf8'),
    /each\([\s\S]*?item\) => item.id/,
  )
})

test('attribute modal localizes runtime copy before loading and after context arrives', () => {
  assert.equal(typeof definition.labels, 'function')
  const early = typeof definition.labels === 'function' ? definition.labels() : definition.labels!
  assert.equal(early['recordModal.loading'], 'Đang tải…')
  assert.equal(early['recordModal.notFound'], ATTRIBUTE_RECORD_LABELS.vi['recordModal.notFound'])
  for (const lang of ['vi', 'en'] as const) {
    assert.deepEqual(Object.keys(ATTRIBUTE_RECORD_LABELS[lang]).sort(), Object.keys(RECORD_LABELS).sort())
    const c = context()
    c.t = (key) => ATTRIBUTE_RECORD_LABELS[lang][key] ?? key
    const html = renderToString(definition.actions!(c) as TemplateResult)
    assert.ok(html.includes(lang === 'vi' ? 'Đóng' : 'Close'))
    assert.doesNotMatch(html, /recordModal.close/)
  }
})
