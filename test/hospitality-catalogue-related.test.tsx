import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderToString } from '@ketvietlab/ketjs-view'
import { catalogueRelated } from '../packages/ketsuite/src/modules/hospitality_core/records/catalogue-related.tsx'
import { messages } from '../packages/ketsuite/src/modules/hospitality_core/messages.ts'
import { hospitalityRecordBack } from '../packages/ketsuite/src/modules/hospitality_core/screens/scoped-href.ts'

const options = {
  locale: 'en' as const,
  timezone: 'Asia/Ho_Chi_Minh',
  t: (key: string) => String(messages.en[key.replace('hospitality_core.', '')] ?? key),
}

test('catalogue related work returns to its owner with collection state and current scope', () => {
  const fallback = '/admin/hospitality/rooms'
  for (const path of ['rooms', 'room-types']) {
    const owner = `/admin/hospitality/${path}/record?company=other&branch=other&lang=vi&returnTo=${encodeURIComponent(`/admin/hospitality/${path}?q=Deluxe&page=2#row=record`)}`
    const current = `http://hospitality.local/admin/hospitality/properties/hotel?returnTo=${encodeURIComponent(owner)}&company=current&branch=admitted&lang=en`
    const back = new URL(hospitalityRecordBack(current, fallback), current)
    assert.equal(back.pathname, `/admin/hospitality/${path}/record`)
    assert.equal(back.searchParams.get('company'), 'current')
    assert.equal(back.searchParams.get('branch'), 'admitted')
    assert.equal(back.searchParams.get('lang'), 'en')
    assert.equal(back.searchParams.get('returnTo'), `/admin/hospitality/${path}?q=Deluxe&page=2#row=record`)
  }
  for (const unsafe of [
    'https://other.invalid/admin/hospitality/rooms/r',
    '/admin/user/r',
    '/admin/hospitality/rooms/r/private',
  ]) {
    const current = `http://hospitality.local/admin/hospitality/properties/hotel?returnTo=${encodeURIComponent(unsafe)}&company=current`
    assert.equal(hospitalityRecordBack(current, fallback), `${fallback}?company=current`)
  }
})

test('catalogue related work shows recorded actions in property time and guarded destinations', () => {
  const html = renderToString(
    catalogueRelated({
      ...options,
      related: {
        content: '/admin/hospitality/properties/hotel?section=content',
        operations: '/admin/hospitality/housekeeping/rooms/room',
      },
      record: {
        history: [
          { action: 'saveRoom', occurredAt: '2026-10-29T00:00:00Z', actorName: 'Synthetic operator' },
          { action: 'archiveRoom', occurredAt: '2026-10-29T00:01:00Z', actorId: null, active: false },
          { action: 'credentials', occurredAt: '2026-10-29T00:02:00Z', actorName: 'DO-NOT-EXPOSE' },
        ],
      },
    }),
  )
  assert.match(html, /07:00/)
  assert.match(html, /Synthetic operator/)
  assert.match(html, /Archived/)
  assert.match(html, /data-record-leave=""/)
  assert.match(html, /Manage photos and content/)
  assert.doesNotMatch(html, /DO-NOT-EXPOSE|credentials|hospitality_core\./)
})

test('catalogue related history is bounded and does not invent legacy field differences', () => {
  const history = Array.from({ length: 24 }, (_, index) => ({
    action: 'saveRoomType',
    occurredAt: '2026-10-29T00:00:00Z',
    actorName: index < 20 ? 'Recorded actor' : 'OUTSIDE-WINDOW',
    active: { secret: 'DO-NOT-EXPOSE' },
    details: { guestName: 'DO-NOT-EXPOSE' },
  }))
  const html = renderToString(catalogueRelated({ ...options, record: { history } }))
  assert.equal((html.match(/Recorded actor/g) ?? []).length, 20)
  assert.doesNotMatch(html, /OUTSIDE-WINDOW|DO-NOT-EXPOSE|data-record-leave/)
})
