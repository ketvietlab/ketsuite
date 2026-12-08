import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderToString } from '@ketvietlab/ketjs-view'
import { NativeImageField } from '../packages/ketsuite/src/ui/native-image-field.tsx'
import { installNativeImageFields } from '../packages/ketsuite/src/ui/client/native-image-field.ts'

test('native multipart image fields use the public drop zone and retain one native, keyboard accessible picker', () => {
  const html = renderToString(
    <NativeImageField
      id="gallery-file"
      name="file"
      label="Image"
      chooseLabel="Choose image"
      help="JPG, PNG or WebP"
      multipleError="Choose one image"
      required
    />,
  )
  assert.match(html, /data-ui="image-drop-zone"/)
  assert.match(html, /data-ui="image-drop-picker"/)
  assert.match(html, /type="file"[^>]*name="file"/)
  assert.match(html, /aria-label="Choose image"/)
  assert.match(html, /aria-describedby="gallery-file-help"/)
  assert.match(html, /id="gallery-file-help"/)
  assert.doesNotMatch(html, /<form\b|data-record-submit|data-ui="file-upload"/)
})

test('native image previews retain the multipart input, revoke replacements and clean up removed fields', (t) => {
  const keys = ['Element', 'HTMLInputElement', 'MutationObserver'] as const
  const before = keys.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const)
  const originalCreate = URL.createObjectURL,
    originalRevoke = URL.revokeObjectURL
  let serial = 0,
    scan = () => {}
  const revoked: string[] = []
  URL.createObjectURL = () => `blob:synthetic-${++serial}`
  URL.revokeObjectURL = (url) => {
    revoked.push(url)
  }
  const preview = {
    hidden: true,
    src: '',
    removeAttribute: () => {
      preview.src = ''
    },
  }
  const empty = { hidden: false },
    zone = { dataset: { drag: '' } }
  const field = {
    isConnected: true,
    querySelector: (selector: string) =>
      selector.includes('preview')
        ? preview
        : selector.includes('empty')
          ? empty
          : selector.includes('zone')
            ? zone
            : input,
  }
  class Input extends EventTarget {
    type = 'file'
    disabled = false
    files = [{ type: 'image/png', name: 'first.png' }]
    setCustomValidity(_message: string) {}
    closest() {
      return field
    }
  }
  const input = new Input(),
    document = Object.assign(new EventTarget(), { body: {} })
  Object.defineProperty(globalThis, 'Element', { value: Input, configurable: true })
  Object.defineProperty(globalThis, 'HTMLInputElement', { value: Input, configurable: true })
  Object.defineProperty(globalThis, 'MutationObserver', {
    value: class {
      constructor(callback: () => void) {
        scan = callback
      }
      observe() {}
      disconnect() {}
    },
    configurable: true,
  })
  const controller = new AbortController(),
    cleanup = installNativeImageFields(document as unknown as Document, controller.signal)
  t.after(() => {
    controller.abort()
    cleanup()
    URL.createObjectURL = originalCreate
    URL.revokeObjectURL = originalRevoke
    for (const [key, descriptor] of before) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  })
  const change = () => {
    const event = new Event('change')
    Object.defineProperty(event, 'target', { value: input })
    document.dispatchEvent(event)
  }
  change()
  assert.equal(preview.src, 'blob:synthetic-1')
  assert.equal(preview.hidden, false)
  assert.equal(empty.hidden, true)
  assert.equal(input.files[0]!.name, 'first.png', 'the native multipart selection is unchanged')
  input.files = [{ type: 'image/jpeg', name: 'replacement.jpg' }]
  change()
  assert.deepEqual(revoked, ['blob:synthetic-1'])
  assert.equal(preview.src, 'blob:synthetic-2')
  input.files = [{ type: 'text/plain', name: 'invalid.txt' }]
  change()
  assert.equal(preview.hidden, true)
  assert.equal(empty.hidden, false)
  assert.deepEqual(revoked, ['blob:synthetic-1', 'blob:synthetic-2'])
  input.files = [{ type: 'image/webp', name: 'final.webp' }]
  change()
  field.isConnected = false
  scan()
  assert.deepEqual(revoked, ['blob:synthetic-1', 'blob:synthetic-2', 'blob:synthetic-3'])
})
