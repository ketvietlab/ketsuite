import assert from 'node:assert/strict'
import { test } from 'node:test'
import { recordModalReturnLink } from '../packages/ketsuite/src/ui/client/record-runtime.tsx'

const base =
  'https://hotel.test/admin/hospitality/housekeeping?company=hotel&q=HK&assignee=user%3Aa&pageSize=1'
const opened = `${base}&record=hospitality.cleaningTask%3Aone`
function link(href: string, disabled = false, inert = false): HTMLAnchorElement {
  return {
    href,
    getAttribute: () => (disabled ? 'true' : null),
    closest: () => (inert ? {} : null),
  } as unknown as HTMLAnchorElement
}
test('deep-linked record close resolves only the same record in the same collection and filters', () => {
  const correct = link(
    `${base.replace('company=hotel&q=HK', 'q=HK&company=hotel')}&record=hospitality.cleaningTask%3Aone`,
  )
  const wrong = [
    link(opened.replace('%3Aone', '%3Atwo')),
    link(opened.replace('cleaningTask', 'room')),
    link(opened.replace('company=hotel', 'company=other')),
    link(opened.replace('q=HK', 'q=other')),
    link(opened.replace('user%3Aa', 'unassigned')),
    link(opened.replace('pageSize=1', 'pageSize=25')),
    link(opened.replace('/housekeeping?', '/rooms?')),
    link(opened.replace('hotel.test', 'other.test')),
    link(opened, true),
    link(opened, false, true),
  ]
  assert.equal(recordModalReturnLink(wrong, opened, 'hospitality.cleaningTask', 'one'), null)
  assert.equal(recordModalReturnLink([...wrong, correct], opened, 'hospitality.cleaningTask', 'one'), correct)
})
