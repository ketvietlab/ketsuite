import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderToString } from '@ketvietlab/ketjs-view'
import { policyChangedFields } from '../packages/ketsuite/src/modules/hospitality_core/functions/policy-history.ts'
import { catalogueDefinition } from '../packages/ketsuite/src/modules/hospitality_core/records/catalogue-modal.tsx'
import { policySnapshotItems } from '../packages/ketsuite/src/modules/hospitality_core/records/policy-snapshot.ts'
import { catalogueRecords } from '../packages/ketsuite/src/modules/hospitality_core/records/config.ts'
import { messages } from '../packages/ketsuite/src/modules/hospitality_core/messages.ts'

const t = (key: string) => String(messages.en[key.replace('hospitality_core.', '')] ?? key)

test('policy history projects only changed catalogue field names, never event text or guest data', () => {
  const fields = policyChangedFields([
    'name',
    'name',
    'guestName',
    { description: 'DO-NOT-EXPOSE' },
    'description',
    'active',
  ])
  assert.deepEqual(fields, ['name', 'description', 'active'])
  assert.deepEqual(policyChangedFields({ name: 'DO-NOT-EXPOSE' }), [])
})

test('policy form has one editable field set, active state and divided recorded history', () => {
  const config = catalogueRecords.find((record) => record.kind === 'policy')!
  const definition = catalogueDefinition(config)
  const context: Parameters<NonNullable<typeof definition.body>>[0] = {
    kind: 'hospitality.policy',
    id: 'policy',
    creating: false,
    tab: '',
    t,
    fieldError: () => null,
    draft: (_name, fallback = '') => fallback,
    draftChecked: (_name, _value, fallback = false) => fallback,
    state: (_name, fallback = '') => fallback,
    outcome: () => null,
    busy: false,
    dialog: null,
    href: () => '',
    data: {
      canSave: true,
      locale: 'en',
      commandKey: 'key',
      choices: {},
      record: {
        timezone: 'UTC',
        history: [
          {
            created: false,
            occurredAt: '2026-10-29T00:00:00Z',
            actorName: 'Synthetic actor',
            changedFields: ['name', 'guestName', { value: 'DO-NOT-EXPOSE' }],
          },
        ],
      },
    },
  }
  const html = renderToString(<>{definition.body!(context)}</>)
  assert.match(html, /name="active"/)
  for (const field of config.fields)
    assert.equal((html.match(new RegExp(`name="${field.name}"`, 'g')) ?? []).length, 1, field.name)
  assert.match(html, /data-divided="true"/, 'Policy host must render divided conditions and recorded history')
  assert.match(html, /Synthetic actor/)
  assert.match(html, /UTC/)
  assert.equal((html.match(/<form\b/g) ?? []).length, 1)
  assert.doesNotMatch(html, /DO-NOT-EXPOSE|guestName|data-ui="surface"|hospitality_core\./)
})

test('booking policy facts use agreed text and identify legacy records without fabricating a snapshot', () => {
  const captured = policySnapshotItems(
    {
      cancellationPolicyType: 'strict',
      cancellationPolicyName: 'Agreed name',
      cancellationPolicyDescription: 'Agreed guest terms',
      cancellationPolicy: { name: 'TODAY-NOT-AGREED' },
    },
    t,
  )
  assert.deepEqual(
    captured.map((item) => item.value),
    ['Agreed name', 'Agreed guest terms'],
  )
  const legacy = policySnapshotItems(
    { cancellationPolicyType: 'strict', cancellationPolicy: { name: 'TODAY-NOT-AGREED' } },
    t,
  )
  assert.ok(legacy.every((item) => item.value.includes('legacy record')))
  assert.doesNotMatch(JSON.stringify(legacy), /TODAY-NOT-AGREED/)
  assert.deepEqual(policySnapshotItems({}, t), [])
})
