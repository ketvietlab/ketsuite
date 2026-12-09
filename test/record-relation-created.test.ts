import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

// Execute the production registration with real EventTarget/AbortSignal semantics.
// The surrounding comments delimit the mount fragment even if the listener is removed.
const runtime = readFileSync('packages/ketsuite/src/ui/client/record-runtime.tsx', 'utf8')
const start = runtime.indexOf('// A design-system `RelationSelect`')
const end = runtime.indexOf('// An input or select carrying', start)
assert.ok(start >= 0 && end > start, 'the mount fragment must exist')
const register = new Function('root', 'open', 'load', 'lifetime', runtime.slice(start, end))

function harness() {
  const root = new EventTarget()
  const lifetime = new AbortController()
  let current: { id: string } | null = { id: 'template-1' }
  const calls: unknown[][] = []
  register(
    root,
    () => current,
    (...args: unknown[]) => calls.push(args),
    lifetime.signal,
  )
  return {
    root,
    calls,
    lifetime,
    select: (id: string | null) => {
      current = id === null ? null : { id }
    },
    created: () => root.dispatchEvent(new Event('faifo:relation-created')),
  }
}

test('relation-created reads the currently open record exactly once and quietly', () => {
  const h = harness()
  h.created()
  assert.deepEqual(h.calls, [['template-1', true]])
  h.select('template-2')
  h.created()
  assert.deepEqual(h.calls, [
    ['template-1', true],
    ['template-2', true],
  ])
  h.lifetime.abort()
})

test('relation-created does not read when no record is open', () => {
  const h = harness()
  h.select(null)
  h.created()
  assert.deepEqual(h.calls, [])
  // Opening later must still work; closing again must not refresh the old record.
  h.select('template-3')
  h.created()
  h.select(null)
  h.created()
  assert.deepEqual(h.calls, [['template-3', true]])
  h.lifetime.abort()
})

test('relation-created listener is removed when the runtime lifetime is disposed', () => {
  const h = harness()
  h.created()
  assert.deepEqual(h.calls, [['template-1', true]])
  h.lifetime.abort()
  h.created()
  assert.equal(h.calls.length, 1)
  // Reusing the host for a new runtime must not retain the disposed listener.
  const nextLifetime = new AbortController()
  const nextCalls: unknown[][] = []
  register(
    h.root,
    () => ({ id: 'template-4' }),
    (...args: unknown[]) => nextCalls.push(args),
    nextLifetime.signal,
  )
  h.created()
  assert.equal(h.calls.length, 1)
  assert.deepEqual(nextCalls, [['template-4', true]])
  nextLifetime.abort()
})

test('relation-created gives the focus back to the control that last held it once the read redraws the record', async () => {
  const frames: Array<() => void> = []
  const body = { id: '', isConnected: true }
  const focused: string[] = []
  const page = {
    body,
    activeElement: body as { id: string; isConnected: boolean },
    getElementById: (id: string) => ({ focus: () => focused.push(id) }),
  }
  const globals = globalThis as unknown as Record<string, unknown>
  const saved = { document: globals.document, frame: globals.requestAnimationFrame }
  globals.document = page
  globals.requestAnimationFrame = (run: () => void) => frames.push(run)
  const focusIn = (root: EventTarget, id: string) => {
    const event = new Event('focusin')
    Object.defineProperty(event, 'target', { value: { id } })
    root.dispatchEvent(event)
  }
  try {
    let finish = () => {}
    const root = new EventTarget()
    const lifetime = new AbortController()
    register(
      root,
      () => ({ id: 'template-1' }),
      () => new Promise<void>((resolve) => (finish = resolve)),
      lifetime.signal,
    )
    // The dialog's name field, then the picker's own control once the dialog closes.
    focusIn(root, 'product-record-tagIds-relation-editor-name')
    root.dispatchEvent(new Event('faifo:relation-created'))
    focusIn(root, 'product-record-tagIds')
    // The read redraws the island: the old control is gone and the focus is on the body.
    finish()
    await new Promise((resolve) => setTimeout(resolve, 0))
    frames.shift()!()
    assert.deepEqual(focused, ['product-record-tagIds'])

    // Focus the reader has moved elsewhere meanwhile stays where they put it.
    root.dispatchEvent(new Event('faifo:relation-created'))
    page.activeElement = { id: 'product-record-name', isConnected: true }
    finish()
    await new Promise((resolve) => setTimeout(resolve, 0))
    frames.shift()!()
    assert.deepEqual(focused, ['product-record-tagIds'])
    lifetime.abort()
  } finally {
    globals.document = saved.document
    globals.requestAnimationFrame = saved.frame
  }
})
