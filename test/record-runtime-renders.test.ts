// The record runtime renders a page as one view over every signal it holds, so each write
// that changes nothing still renders the whole record again (about 5 ms for a product with 50
// variants). These are the writes a page makes when nothing changed: a context read again and
// answered the same, view state cleared while already clear, an upload card dropped that was
// never there.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test, type TestContext } from 'node:test'
import { effect, signal } from '@ketvietlab/ketjs-view'
import { createRecordPageRuntime } from '../packages/ketsuite/src/ui/client/record-page-runtime.ts'
import {
  adoptRecordContext,
  EMPTY_VIEW_STATE,
  recordUploadViewState,
  settleRecordDraftBaselines,
} from '../packages/ketsuite/src/ui/client/record-runtime.tsx'

type Drafts = Parameters<typeof settleRecordDraftBaselines>[0]
const drafts = (values: Record<string, string> = {}, initialValues: Record<string, string> = {}): Drafts => ({
  values,
  checks: {},
  initialValues,
  initialChecks: {},
})

const runtime = readFileSync('packages/ketsuite/src/ui/client/record-runtime.tsx', 'utf8')

/** Renders of a view that reads `read`, counted from now. */
const renders = (read: () => void) => {
  let count = -1
  const stop = effect(() => {
    read()
    count++
  })
  return { count: () => count, stop }
}

test('record drafts: settling baselines that are all captured keeps the same state', () => {
  const held = drafts({ name: 'Typed' }, { name: 'Saved' })
  assert.equal(settleRecordDraftBaselines(held), held)
  const empty = drafts()
  assert.equal(settleRecordDraftBaselines(empty), empty)
  const seeded = drafts({ name: 'Typed' }, { name: 'Saved', code: 'SR-1' })
  const settled = settleRecordDraftBaselines(seeded)
  assert.notEqual(settled, seeded)
  assert.deepEqual(settled.initialValues, { name: 'Saved' }, 'a baseline nobody captured is dropped')
  const checked = { ...drafts(), initialChecks: { 'tags\u0000a': true } }
  assert.deepEqual(settleRecordDraftBaselines(checked).initialChecks, {})
})

/** The page's context, read through the page runtime's Mirror from a server answering `body()`. */
const mirroredPage = (t: TestContext, body: () => unknown) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'location')
  Object.defineProperty(globalThis, 'location', {
    value: new URL('https://suite.test/admin/product/templates/t1'),
    configurable: true,
  })
  const lifetime = new AbortController()
  t.after(() => {
    lifetime.abort()
    if (original) Object.defineProperty(globalThis, 'location', original)
    else Reflect.deleteProperty(globalThis, 'location')
  })
  t.mock.method(globalThis, 'fetch', async () => Response.json(body()))
  const page = createRecordPageRuntime<{ record: { name: string } }>({ kind: 'product.template' })
  page.attach(lifetime.signal)
  const read = async () => {
    const answer = await page.read('/admin/product/templates/t1/context', new AbortController().signal)
    assert.ok(answer.ok && answer.value)
    return answer.value
  }
  return { page, read }
}

test('record page: a context read again and answered the same does not render the page again', async (t) => {
  let name = 'Serum'
  const { read } = mirroredPage(t, () => ({ data: { record: { name } } }))
  const envelope = signal<Awaited<ReturnType<typeof read>> | null>(null)
  const recordDrafts = signal(drafts())
  const dialogDrafts = signal(drafts())
  const view = renders(() => {
    envelope()
    recordDrafts()
    dialogDrafts()
  })
  t.after(view.stop)
  const state = { envelope, recordDrafts, dialogDrafts }

  adoptRecordContext(state, await read())
  assert.equal(view.count(), 1)
  // The render seeds a baseline for every field it draws, as `draft()` does.
  recordDrafts.peek().initialValues.name = 'Serum'

  adoptRecordContext(state, await read())
  assert.equal(view.count(), 1, 'the Mirror kept the envelope, so nothing renders')
  assert.deepEqual(recordDrafts().initialValues, { name: 'Serum' }, 'the baseline still matches the record')

  // A command's own drafts are still consumed when its re-read changed nothing.
  let consumed = 0
  adoptRecordContext(state, await read(), () => {
    consumed++
  })
  assert.equal(consumed, 1)

  name = 'Serum 2'
  adoptRecordContext(state, await read())
  assert.equal(view.count(), 2, 'a changed record renders once')
  assert.equal(envelope()?.data.record.name, 'Serum 2')
  assert.deepEqual(recordDrafts().initialValues, {}, 'baselines seeded from the old record are dropped')
})

test('record page: clearing view state that is already clear renders nothing', (t) => {
  const page = createRecordPageRuntime({ kind: 'product.template' })
  const lifetime = new AbortController()
  page.attach(lifetime.signal)
  t.after(() => lifetime.abort())
  assert.equal(page.viewState(), EMPTY_VIEW_STATE)
  assert.equal(page.dialogViewState(), EMPTY_VIEW_STATE)
  const view = renders(() => {
    page.viewState()
    page.dialogViewState()
  })
  t.after(view.stop)
  page.viewState.set(EMPTY_VIEW_STATE)
  page.dialogViewState.set(EMPTY_VIEW_STATE)
  assert.equal(view.count(), 0)
  page.viewState.set({ editor: 'note-1' })
  page.viewState.set(EMPTY_VIEW_STATE)
  page.viewState.set(EMPTY_VIEW_STATE)
  assert.equal(view.count(), 2, 'opened, then cleared once')
})

test('record page: an upload card that is not there is taken away without a write', () => {
  const current = { editor: 'note-1' }
  assert.equal(recordUploadViewState(current, 'image-add', null), current)
  const uploading = recordUploadViewState(current, 'image-add', {
    status: 'uploading',
    name: 'front.png',
    src: 'blob:front',
  })
  assert.deepEqual(uploading, {
    editor: 'note-1',
    'upload:image-add': 'uploading',
    'upload:image-add:name': 'front.png',
    'upload:image-add:src': 'blob:front',
  })
  const failed = recordUploadViewState(uploading, 'image-add', {
    status: 'error',
    name: 'front.png',
    error: 'Too large',
  })
  assert.deepEqual(failed, {
    editor: 'note-1',
    'upload:image-add': 'error',
    'upload:image-add:name': 'front.png',
    'upload:image-add:error': 'Too large',
  })
  assert.deepEqual(recordUploadViewState(failed, 'image-add', null), { editor: 'note-1' })
  assert.equal(recordUploadViewState(failed, 'other-form', null), failed)
})

test('record runtime: every clear writes the shared empty value, and paired writes render once', () => {
  // A fresh `[]` or `{}` anywhere in the write, a conditional included, is a new value and renders.
  assert.doesNotMatch(runtime, /issues\.set\([^)\n]*\[\]/u, 'clearing issues writes NO_ISSUES')
  assert.doesNotMatch(
    runtime,
    /[vV]iewState\.set\([^)\n]*\{\}/u,
    'clearing view state writes EMPTY_VIEW_STATE',
  )
  assert.match(runtime, /const issues = signal<RecordIssue\[\]>\(NO_ISSUES\)/u)
  assert.equal(
    (runtime.match(/\?\? signal<Record<string, string>>\(EMPTY_VIEW_STATE\)/gu) ?? []).length,
    2,
    'a page without the page runtime starts from the same empty value',
  )
  assert.match(
    runtime,
    /const adopt = \(next: RecordContextEnvelope<Data>, consumeDrafts\?: \(\) => void\): void =>\s+adoptRecordContext\(\{ envelope, recordDrafts, dialogDrafts \}, next, consumeDrafts\)/u,
  )
  assert.match(runtime, /if \(values !== current\) store\.set\(values\)/u)
  assert.match(
    runtime,
    /const dropUpload = \(formId: string\): void =>\s+batch\(\(\) => \{\s+setUpload\(formId, viewState, null\)\s+setUpload\(formId, dialogViewState, null\)/u,
  )
  assert.match(
    runtime,
    /if \(uploadFile\)\s+batch\(\(\) => \{\s+if \(uploadFiles\.get\(form\.id\) !== uploadFile\) setUpload\(form\.id, uploadStore, null\)/u,
  )
})
