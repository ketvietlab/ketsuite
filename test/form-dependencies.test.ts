import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderToString } from '@ketvietlab/ketjs-view'
import { RecordForm } from 'faifo-design'
import { recordForm } from '../packages/ketsuite/src/ui/form.tsx'
import { attachFieldDependencies } from '#faifo-design/runtime/field-dependencies.js'

test('public and native RecordForm emit the same opt-in dependency contract', () => {
  const fields = [
    { id: 'term', name: 'term', label: 'Term', value: 'net30' },
    { id: 'due', name: 'due', label: 'Due', type: 'date' as const, readOnlyWhen: 'term' },
    { id: 'note', name: 'note', label: 'Note', hiddenWhen: 'term' },
  ]
  for (const html of [
    renderToString(RecordForm({ action: '/', fields, submitLabel: 'Save' })),
    renderToString(recordForm({ action: '/', fields, submit: 'Save', submitVariant: 'primary' })),
  ]) {
    assert.match(html, /data-field-dependencies=/)
    assert.match(html, /readOnlyWhen/)
    assert.match(html, /hiddenWhen/)
    assert.match(html, /name="due"/)
  }
})

test('dependencies initialize, change and restore only after last dispose', () => {
  class Element extends EventTarget {
    hidden = false
    controls: Input[] = []
    contains(node: unknown) {
      return node === this || this.controls.includes(node as Input)
    }
  }
  class Input extends Element {
    name = ''
    value = ''
    type = 'text'
    checked = false
    disabled = false
    readOnly = false
    wrapper = new Element()
    closest() {
      return this.wrapper
    }
  }
  class Select extends Input {}
  class Textarea extends Input {}
  class Button extends Input {}
  class Form extends Element {
    dataset = {
      fieldDependencies: JSON.stringify([
        { name: 'due', readOnlyWhen: 'term' },
        { name: 'note', hiddenWhen: 'term' },
      ]),
    }
    elements: Input[] = []
    matches() {
      return true
    }
    querySelectorAll() {
      return []
    }
  }
  const observers: Observer[] = []
  class Observer {
    stopped = false
    fn: () => void
    constructor(fn: () => void) {
      this.fn = fn
      observers.push(this)
    }
    observe() {}
    disconnect() {
      this.stopped = true
    }
  }
  const globals = {
    HTMLElement: Element,
    HTMLInputElement: Input,
    HTMLSelectElement: Select,
    HTMLTextAreaElement: Textarea,
    HTMLButtonElement: Button,
    HTMLFormElement: Form,
    MutationObserver: Observer,
  }
  const originals = new Map(
    Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]),
  )
  for (const [key, value] of Object.entries(globals))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  try {
    const form = new Form()
    const term = new Input()
    term.name = 'term'
    term.value = 'net30'
    const due = new Input()
    due.name = 'due'
    due.type = 'date'
    const note = new Input()
    note.name = 'note'
    form.elements = [term, due, note]
    const detach = attachFieldDependencies(form as unknown as HTMLFormElement)
    const detachAgain = attachFieldDependencies(form as unknown as HTMLFormElement)
    assert.equal(due.readOnly, true)
    assert.equal(due.disabled, false, 'readonly stays readable/focusable and submitted')
    assert.equal(note.wrapper.hidden, true)
    assert.equal(note.disabled, true)
    term.value = ''
    form.dispatchEvent(new Event('change'))
    assert.equal(due.readOnly, false)
    assert.equal(note.wrapper.hidden, false)
    assert.equal(note.disabled, false)
    term.value = 'net60'
    form.dispatchEvent(new Event('input'))
    assert.equal(due.readOnly, true)
    detach()
    assert.equal(due.readOnly, true)
    detachAgain()
    assert.equal(due.readOnly, false)
    assert.equal(note.wrapper.hidden, false)
    assert.ok(observers.every((observer) => observer.stopped))
    term.value = 'net15'
    form.dispatchEvent(new Event('change'))
    assert.equal(due.readOnly, false)
  } finally {
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})
