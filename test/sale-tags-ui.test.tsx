import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderToString, validateForm, type TemplateResult } from '@ketvietlab/ketjs-view'
import { saleTagModalDefinition as definition } from '../packages/ketsuite/src/modules/sale_backend/screens/tags/modal.tsx'
import { tagForm, TAG_NAME_MAX } from '../packages/ketsuite/src/modules/sale_backend/screens/tags/form.ts'
import { tagQuery } from '../packages/ketsuite/src/modules/sale_backend/screens/tags/query.ts'
import { tagMessages } from '../packages/ketsuite/src/modules/sale_backend/screens/tags/words.ts'
import type { TagModalData } from '../packages/ketsuite/src/modules/sale_backend/screens/tags/types.ts'
import type { RecordContext } from '../packages/ketsuite/src/ui/client/record-runtime.tsx'

const data: TagModalData = {
  lang: 'en',
  record: { id: 'tag', name: 'Tag', active: true, revisionId: 'revision' },
  permissions: { edit: true, lifecycle: true },
  usage: { orders: 3 },
}
const context = (creating = false, permissions = data.permissions): RecordContext<TagModalData> => ({
  id: 'tag',
  kind: 'sale.tag',
  creating,
  tab: '',
  data: { ...data, permissions },
  t: (key) => key,
  outcome: () => null,
  fieldError: (name) => (name === 'name' ? 'Duplicate name' : null),
  draft: (name, fallback = '') => (name === 'name' ? '  Draft raw  ' : fallback),
  draftChecked: (_name, _value, fallback = false) => fallback,
  busy: false,
  dialog: null,
  href: () => '',
  state: (_key, fallback = '') => fallback,
})
const render = (value: unknown) => renderToString(value as TemplateResult)

test('the sales tag form keeps the refused draft and sends the whole input', () => {
  const c = context()
  const html = render(definition.body!(c))
  assert.ok(html.includes('value="  Draft raw  "'))
  assert.match(html, /Duplicate name/)
  const form = new FormData()
  form.set('name', '  Draft raw  ')
  assert.deepEqual(definition.commands!.save!.input!(form, c, {}), {
    id: 'tag',
    expectedRevisionId: 'revision',
    name: '  Draft raw  ',
  })
  assert.deepEqual(definition.commands!.save!.input!(form, context(true), {}), {
    id: 'tag',
    name: '  Draft raw  ',
  })
})

test('the save command declares the form schema and lifecycle commands bypass it', () => {
  assert.equal(definition.commands!.save!.form, tagForm)
  assert.equal(definition.commands!.archive!.form, undefined)
  const ok = { id: 'tag', expectedRevisionId: 'revision' }
  assert.equal(validateForm(tagForm, { ...ok, name: 'x'.repeat(TAG_NAME_MAX) }).valid, true)
  assert.equal(validateForm(tagForm, { id: 'tag', name: 'New' }).valid, true)
  const long = validateForm(tagForm, { ...ok, name: 'x'.repeat(TAG_NAME_MAX + 1) })
  assert.equal(long.valid, false)
  assert.ok(long.fieldErrors.name?.length)
  assert.equal(validateForm(tagForm, { ...ok, name: '' }).valid, false)
  assert.equal(validateForm(tagForm, ok).valid, false)
})

test('a viewer without edit sees facts and no controls', () => {
  const c = context(false, { edit: false, lifecycle: false })
  assert.doesNotMatch(render(definition.body!(c)), /<input/)
  assert.doesNotMatch(render(definition.actions!(c)), /type="submit"/)
})

test('the list query keeps filters, bounds the page and drops the modal state', () => {
  const query = tagQuery(
    new URL(
      'http://local/admin/sales/tags?lang=en&company=acme&status=archived&q=do&record=sale.tag%3Atag&dialog=archive&page=2&pageSize=900',
    ),
  )
  assert.equal(query.pageSize, 100)
  assert.equal(query.page, 2)
  assert.match(query.href, /^\/admin\/sales\/tags\?/)
  assert.match(query.href, /status=archived/)
  assert.doesNotMatch(query.href, /record=|dialog=/)
})

test('both languages word the same keys', () => {
  assert.deepEqual(Object.keys(tagMessages.vi).sort(), Object.keys(tagMessages.en).sort())
})
