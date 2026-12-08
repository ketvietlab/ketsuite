import assert from 'node:assert/strict'
import { test } from 'node:test'
import { recordInvalidFocus } from '../packages/ketsuite/src/ui/client/record-runtime.tsx'

function node(focusable = false, children: HTMLElement[] = [], hidden = false): HTMLElement {
  return {
    hidden,
    getAttribute: () => null,
    matches: (selector: string) => selector.includes('input') && focusable,
    querySelectorAll: () => children,
  } as unknown as HTMLElement
}
const layer = (invalid: HTMLElement[]) => node(false, invalid)
test('record refusals focus the actual field or the first enabled choice inside an invalid group', () => {
  const field = node(true),
    firstChoice = node(true),
    secondChoice = node(true)
  assert.equal(recordInvalidFocus(layer([field])), field)
  const group = node(false, [firstChoice, secondChoice])
  assert.equal(recordInvalidFocus(layer([group, firstChoice, secondChoice])), firstChoice)
})
test('record refusals skip hidden or non-actionable groups, and missing errors do not move focus', () => {
  const field = node(true),
    hidden = node(true, [], true),
    emptyGroup = node(false)
  assert.equal(recordInvalidFocus(layer([hidden, emptyGroup, field])), field)
  assert.equal(recordInvalidFocus(layer([emptyGroup])), null)
  assert.equal(recordInvalidFocus(null), null)
})
