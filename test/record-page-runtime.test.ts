// The Store and Mirror of a record page (ui/client/record-page-runtime.ts): what any page
// that declares `pageRuntime: () => createRecordPageRuntime({ kind })` can rely on.

import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { createRecordPageRuntime } from '../packages/ketsuite/src/ui/client/record-page-runtime.ts'

type Data = { record: Record<string, unknown> }

const CONTEXT = '/admin/things/one/context?lang=vi'

/** The address the page is open at: a read takes its tenant scope from it. */
const atPage = (t: TestContext) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'location')
  Object.defineProperty(globalThis, 'location', {
    value: new URL('https://suite.test/admin/things/one?company=acme&branch=north&page=3'),
    configurable: true,
  })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'location', original)
    else Reflect.deleteProperty(globalThis, 'location')
  })
}

/** One mounted page: the runtime as the record controller creates and attaches it. */
const mountRuntime = (t: TestContext) => {
  const lifetime = new AbortController()
  t.after(() => lifetime.abort())
  const runtime = createRecordPageRuntime<Data>({ kind: 'test.thing' })
  runtime.attach(lifetime.signal)
  return { runtime, lifetime }
}

test('record page runtime: every read asks the server again, in the scope of the page', async (t) => {
  atPage(t)
  const { runtime } = mountRuntime(t)
  let revision = 0
  const fetcher = t.mock.method(globalThis, 'fetch', async (target: string, init: RequestInit) => {
    const url = new URL(target)
    assert.equal(url.origin, 'https://suite.test')
    assert.equal(url.pathname, '/admin/things/one/context')
    assert.equal(url.searchParams.get('lang'), 'vi')
    assert.equal(url.searchParams.get('company'), 'acme')
    assert.equal(url.searchParams.get('branch'), 'north')
    assert.equal(url.searchParams.has('page'), false, 'only a declared query key travels')
    assert.equal(init.credentials, 'same-origin')
    return Response.json({ data: { record: { revisionId: String(++revision) } } })
  })
  const read = () => runtime.read(CONTEXT, new AbortController().signal, ['company', 'branch'])
  assert.deepEqual(await read(), { ok: true, value: { data: { record: { revisionId: '1' } } } })
  // A command may have changed the record: an answer already held is never the answer.
  assert.deepEqual(await read(), { ok: true, value: { data: { record: { revisionId: '2' } } } })
  assert.equal(fetcher.mock.callCount(), 2, 'one request for each read, none besides')
})

test('record page runtime: a refusal, an absent record and a malformed answer stay what they are', async (t) => {
  atPage(t)
  const { runtime } = mountRuntime(t)
  const fetcher = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 403 }))
  const read = () => runtime.read(CONTEXT, new AbortController().signal)
  assert.deepEqual(await read(), { ok: false, status: 403, message: null, issues: [] })
  fetcher.mock.mockImplementation(async () => Response.json(null))
  assert.deepEqual(await read(), { ok: true, value: null })
  fetcher.mock.mockImplementation(async () => Response.json({ data: 'not a record' }))
  await assert.rejects(read(), /Invalid record context/u)
  // A failed read does not poison the next one.
  fetcher.mock.mockImplementation(async () => Response.json({ data: { record: { id: 'one' } } }))
  assert.deepEqual(await read(), { ok: true, value: { data: { record: { id: 'one' } } } })
})

test('record page runtime: view state belongs to one mounted page and ends with it', (t) => {
  atPage(t)
  const first = mountRuntime(t)
  const second = mountRuntime(t)
  first.runtime.viewState.set({ type: 'combo' })
  first.runtime.dialogViewState.set({ warehouse: 'store' })
  assert.deepEqual(first.runtime.viewState(), { type: 'combo' })
  assert.deepEqual(first.runtime.dialogViewState(), { warehouse: 'store' })
  assert.deepEqual(second.runtime.viewState(), {}, 'another page of the same kind shares nothing')
  assert.deepEqual(second.runtime.dialogViewState(), {})
  first.lifetime.abort()
  first.runtime.viewState.set({ type: 'service' })
  assert.equal(first.runtime.viewState().type, 'combo', 'a disposed page takes no more writes')
})

test('record page runtime: a read that is superseded stops its request', async (t) => {
  atPage(t)
  const { runtime } = mountRuntime(t)
  const started = Promise.withResolvers<AbortSignal>()
  t.mock.method(globalThis, 'fetch', async (target: string, init: RequestInit) => {
    if (target.includes('/old/context')) {
      const signal = init.signal
      assert.ok(signal)
      started.resolve(signal)
      return new Promise<Response>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
    }
    return Response.json({ data: { record: { id: 'current' } } })
  })
  const previous = new AbortController()
  const abandoned = assert.rejects(runtime.read('/admin/things/old/context', previous.signal), {
    name: 'AbortError',
  })
  const supersededSignal = await started.promise
  previous.abort()
  const result = await runtime.read('/admin/things/current/context', new AbortController().signal)
  assert.deepEqual(result, { ok: true, value: { data: { record: { id: 'current' } } } })
  await abandoned
  assert.equal(supersededSignal.aborted, true)
})
