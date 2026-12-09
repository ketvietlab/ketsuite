import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderToString } from '@ketvietlab/ketjs-view'
import { catalogueDefinition } from '../packages/ketsuite/src/modules/hospitality_core/records/catalogue-modal.tsx'
import { catalogueRecords } from '../packages/ketsuite/src/modules/hospitality_core/records/config.ts'
import { messages } from '../packages/ketsuite/src/modules/hospitality_core/messages.ts'
import { recordContextRequestHref } from '../packages/ketsuite/src/ui/client/record-runtime.tsx'

const definition = catalogueDefinition(catalogueRecords.find((item) => item.kind === 'notice')!)
type Context = Parameters<NonNullable<typeof definition.actions>>[0]
const context = (data: Record<string, unknown> = {}) =>
  ({
    id: 'notice',
    kind: 'hospitality.notice',
    creating: false,
    busy: false,
    t: (key: string) => messages.en[key.replace('hospitality_core.', '')] ?? key,
    draft: (_name: string, fallback: string) => fallback,
    state: (_name: string, fallback: string) => fallback,
    data: {
      record: { version: 4, state: 'ready', propertyId: 'hotel' },
      canSave: true,
      queue: {
        nextId: 'next',
        nextHref: '/admin/hospitality/stay-notices?page=2&record=hospitality.notice:next',
        listHref: '/admin/hospitality/stay-notices#row=notice',
      },
      commandKey: 'same-idempotency-key',
      ...data,
    },
  }) as unknown as Context

test('notice next aliases retain the normal command identity, version and native form values', () => {
  const form = new FormData()
  form.set('receiptRef', 'actual-external-reference')
  form.set('submittedAt', '2026-10-30T10:05')
  form.set('submissionNote', 'Manual submission evidence')
  const c = context()
  for (const [normal, next] of [
    ['save', 'saveNext'],
    ['confirm', 'confirmNext'],
  ] as const) {
    const command = definition.commands![normal]!,
      alias = definition.commands![next]!
    assert.equal(alias.fn, command.fn)
    assert.deepEqual(alias.input!(form, c, {}), command.input!(form, c, {}))
    assert.equal(alias.navigate!({}, c), c.data.queue!.nextHref)
    assert.equal(
      alias.navigate!({}, context({ queue: { nextId: null, nextHref: null, listHref: '/filtered-list' } })),
      '/filtered-list',
    )
  }
})
test('notice queues offer one normal primary command and a secondary next command; readonly is guarded navigation', () => {
  const render = (data: Record<string, unknown>) =>
    renderToString(definition.actions!(context(data)) as never)
  const editable = render({})
  assert.match(editable, /value="saveNext"/)
  assert.equal((editable.match(/data-variant="primary"/g) ?? []).length, 1)
  const reader = render({ canSave: false, canConfirm: false })
  assert.match(reader, /Open next record/)
  assert.match(reader, /data-record-leave/)
  assert.doesNotMatch(reader, /value="(?:saveNext|confirmNext|save|confirm)"/)
  assert.doesNotMatch(render({ queue: null }), /open next|value="saveNext"/i)
})
test('notice context forwards queue UI state as well as repeated scope, without dropping page size', () => {
  assert.ok('route' in definition.context)
  const current =
    'http://hospitality.local/admin/hospitality/stay-notices?company=c&branch=a&branch=b&q=203&state=ready&sort=createdAt&direction=desc&page=2&pageSize=1'
  const href = new URL(
    recordContextRequestHref(definition.context.route('notice', false), current, definition.context.query),
  )
  assert.equal(href.searchParams.get('q'), '203')
  assert.equal(href.searchParams.get('page'), '2')
  assert.equal(href.searchParams.get('pageSize'), '1')
  assert.deepEqual(href.searchParams.getAll('branch'), ['a', 'b'])
})
