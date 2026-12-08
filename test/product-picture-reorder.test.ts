// The product picture grid's Move handler (product_backend/screens/picture-grid.tsx): it posts the new
// order of the saved pictures on the grid's reorder form and settles only once the page shows it.
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import {
  pictureReorderFormId,
  reorderPictures,
} from '../packages/ketsuite/src/modules/product_backend/screens/picture-grid.tsx'

class FakeForm {
  submitted = 0
  readonly field: FakeInput
  constructor(field: FakeInput) {
    this.field = field
  }
  elements = { namedItem: (name: string) => (name === 'ids' ? this.field : null) }
  requestSubmit() {
    this.submitted += 1
  }
}
class FakeInput {
  value = ''
}

const globals = globalThis as Record<string, unknown>
const saved = ['document', 'HTMLFormElement', 'HTMLInputElement', 'requestAnimationFrame'].map((key) => [
  key,
  globals[key],
])
afterEach(() => {
  for (const [key, value] of saved) globals[key as string] = value
})

/** A page with one picture grid whose rows are `order`, and the reorder form of `formId`. */
const page = (formId: string, order: string[]) => {
  const field = new FakeInput()
  const form = new FakeForm(field)
  const frames: Array<() => void> = []
  const grid = {
    isConnected: true,
    querySelectorAll: () => order.map((id) => row(id)),
  }
  const row = (id: string) => ({
    getAttribute: (name: string) => (name === 'data-picture-id' ? id : null),
    closest: (selector: string) => (selector === '[data-ui="picture-grid"]' ? grid : null),
  })
  Object.assign(globals, {
    HTMLFormElement: FakeForm,
    HTMLInputElement: FakeInput,
    requestAnimationFrame: (callback: () => void) => frames.push(callback),
    document: {
      getElementById: (id: string) => (id === formId ? form : null),
      querySelectorAll: () => order.map((id) => row(id)),
    },
  })
  const frame = () => {
    for (const callback of frames.splice(0)) callback()
  }
  return { form, field, grid, frame, setOrder: (next: string[]) => order.splice(0, order.length, ...next) }
}

const picture = (id: string) => ({ id, name: id })

test('a grid sends its order on the form named after its add form', () => {
  assert.equal(pictureReorderFormId('product-image-add'), 'product-image-add-reorder')
  assert.equal(pictureReorderFormId('product-variant-image-v30'), 'product-variant-image-v30-reorder')
})

test('a move posts every saved picture once, without an uploading card, and waits for the page', async () => {
  const view = page('product-image-add-reorder', ['m1', 'm2', 'upload:product-image-add'])
  let settled = ''
  const moved = reorderPictures('product-image-add-reorder')(
    ['m2', 'upload:product-image-add', 'm1'],
    picture('m1'),
  )
  assert.ok(moved instanceof Promise)
  void moved.then(
    () => (settled = 'resolved'),
    () => (settled = 'rejected'),
  )
  assert.equal(view.field.value, '["m2","m1"]')
  assert.equal(view.form.submitted, 1)

  // The page still shows the old order: the grid keeps waiting.
  view.frame()
  await Promise.resolve()
  assert.equal(settled, '')
  // The refreshed read shows the new one: the move is saved.
  view.setOrder(['m2', 'm1', 'upload:product-image-add'])
  view.frame()
  await Promise.resolve()
  assert.equal(settled, 'resolved')
})

test('a move the page never shows rejects, so the grid announces nothing', async () => {
  const view = page('product-image-add-reorder', ['m1', 'm2'])
  const moved = reorderPictures('product-image-add-reorder', -1)(['m2', 'm1'], picture('m1'))
  view.frame()
  await assert.rejects(moved as Promise<void>)

  // A grid taken off the page meanwhile also stops the wait.
  const gone = page('product-image-add-reorder', ['m1', 'm2'])
  const lost = reorderPictures('product-image-add-reorder')(['m2', 'm1'], picture('m1'))
  gone.grid.isConnected = false
  gone.frame()
  await assert.rejects(lost as Promise<void>)
})

test('without its reorder form on the page a move sends nothing', () => {
  const view = page('product-image-add-reorder', ['m1', 'm2'])
  assert.equal(reorderPictures('product-variant-image-v30-reorder')(['m2', 'm1'], picture('m1')), undefined)
  assert.equal(view.form.submitted, 0)
  assert.equal(view.field.value, '')
})
