import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Translator } from '@ketvietlab/ketjs'
import { renderToString } from '@ketvietlab/ketjs-view'
import {
  housekeepingRoomsScreen,
  type RoomBoardData,
} from '../packages/ketsuite/src/modules/hospitality_core/screens/housekeeping-rooms.tsx'
import { messages } from '../packages/ketsuite/src/modules/hospitality_core/messages.ts'
import {
  roomOperationsWorkbench,
  type RoomOperationsRecord,
} from '../packages/ketsuite/src/modules/hospitality_core/screens/room-operations-workbench.tsx'
import { housekeepingRoomDetailScreen } from '../packages/ketsuite/src/modules/hospitality_core/screens/housekeeping-room-detail.tsx'
import { hospitalityRecordBack } from '../packages/ketsuite/src/modules/hospitality_core/screens/scoped-href.ts'

const translate = ((key: string) => messages.en[key.replace('hospitality_core.', '')] ?? key) as Translator
translate.locale = 'en'
translate.has = () => true
translate.resolves = () => true
const selected = {
  id: 'r',
  code: '202',
  name: 'Room 202',
  status: 'occupied',
  capacity: 2,
  propertyId: 'p',
  roomTypeId: 'type',
  floorId: null,
  tasks: [],
  block: null,
}
const data = {
  property: { id: 'p', name: 'Hotel', timezone: 'Asia/Ho_Chi_Minh', inspectionRequired: false },
  rows: [selected],
  selected,
  total: 1,
  page: 1,
  pages: 1,
  counts: { state: {} },
  query: { q: '202' },
} as unknown as RoomBoardData
const source = new URL('https://hotel.test/admin/hospitality/housekeeping/rooms?company=hotel&q=202&peek=r')
const render = (value: RoomBoardData) =>
  renderToString(housekeepingRoomsScreen(translate, value, 'en', {}, source, <></>) as never)
test('room preview keeps non-modal public Peek and shows separately authorized guest context and scoped action', () => {
  const html = render({
    ...data,
    guestContext: {
      partial: false,
      allocations: [
        {
          kind: 'occupied',
          stayId: 'stay',
          reservationId: 'booking',
          code: 'DP-1',
          guestName: 'Nguyễn An',
          checkIn: '2026-10-30T07:00:00Z',
          checkOut: '2026-10-31T05:00:00Z',
          expectedArrivalTime: null,
          action: 'move',
          href: '/admin/hospitality/reservations/booking?company=hotel&dialog=move&returnTo=%2Fadmin%2Fhospitality%2Fhousekeeping%2Frooms%3Fq%3D202%26peek%3Dr',
        },
      ],
    },
  })
  assert.match(html, /data-ui="peek"/)
  assert.doesNotMatch(html, /aria-modal="true"/)
  assert.match(html, /Guests and room allocations/)
  assert.match(html, /Nguyễn An/)
  assert.match(html, /Move guest to another room/)
  assert.match(html, /dialog=move&amp;returnTo=/)
})
test('ordinary housekeeping board carries no guest names or guest actions, while bounded context warns clearly', () => {
  assert.doesNotMatch(render(data), /Guests and room allocations|Move guest to another room|Nguyễn An/)
  assert.match(render({ ...data, guestContext: { allocations: [], partial: true } }), /Showing at most 20/)
})
test('room operation dialogs use inline public fields, keep refused notes and retain the filtered native POST target', () => {
  const record: RoomOperationsRecord = {
    room: { id: 'r', code: '203', status: 'available', active: true, version: 3, propertyId: 'p' },
    property: { id: 'p', timezone: 'Asia/Ho_Chi_Minh', inspectionRequired: true },
    blocks: [],
    history: [],
  }
  for (const kind of ['ooo', 'oos']) {
    const url = new URL(source)
    url.searchParams.set('dialog', 'block')
    url.searchParams.set('kind', kind)
    const html = renderToString(
      roomOperationsWorkbench(
        translate,
        record,
        url,
        { blockRoom: true },
        ['Refused'],
        { reason: '  draft <reason>  ', backLocal: '16:30' },
        true,
      ) as never,
    )
    assert.equal((html.match(/data-layout="inline"/g) ?? []).length, 2)
    assert.match(html, /draft &lt;reason&gt;/)
    assert.match(html, /data-unsaved-prompt=/)
    assert.match(html, /data-initial-draft="true"/)
    assert.match(html, /q=202|q=20/)
    assert.match(html, /name="expectedVersion" value="3"/)
    assert.match(html, kind === 'ooo' ? /name="until"/ : /name="backLocal"/)
  }
  const inspecting = { ...record, room: { ...record.room!, status: 'inspection' } }
  const url = new URL(source)
  url.searchParams.set('dialog', 'fail')
  assert.match(
    renderToString(
      roomOperationsWorkbench(
        translate,
        inspecting,
        url,
        { inspectRoom: true },
        [],
        undefined,
        true,
      ) as never,
    ),
    /data-layout="inline"/,
  )
})
test('legacy room detail has no status or assignment writes without explicit capability, and its public form owns one Surface', () => {
  const room = {
    ...selected,
    status: 'available',
    active: true,
    currentStay: { id: 'legacy-stay', partner: { name: 'PRIVATE_GUEST' } },
  } as unknown as Parameters<typeof housekeepingRoomDetailScreen>[1]
  const renderDetail = (options?: Parameters<typeof housekeepingRoomDetailScreen>[10]) =>
    renderToString(
      housekeepingRoomDetailScreen(
        translate,
        room,
        [],
        'en',
        'Asia/Ho_Chi_Minh',
        {},
        null,
        [],
        undefined,
        '/admin/hospitality/housekeeping/rooms?q=202',
        options,
      ) as never,
    )
  assert.equal(
    /data-ui="record-form"|record=hospitality.cleaningTask|PRIVATE_GUEST/.test(renderDetail()),
    false,
  )
  const html = renderDetail({
    canSetStatus: true,
    canAssign: true,
    actionHref: '/admin/hospitality/housekeeping/rooms/r?company=hotel&branches=one&lang=en',
    draft: { note: '  raw <note>  ' },
  })
  assert.equal((html.match(/data-layout="inline"/g) ?? []).length, 2)
  assert.match(html, /raw &lt;note&gt;/)
  assert.match(html, /action="[^"]*company=hotel&amp;branches=one/)
  assert.match(html, /record=hospitality.cleaningTask%3Anew/)
  assert.equal((html.match(/data-ui="surface"/g) ?? []).length, 3)
  assert.match(
    renderDetail({
      guest: {
        name: 'Authorized guest',
        href: '/admin/hospitality/reservations/one?dialog=move',
        move: true,
      },
    }),
    /Authorized guest|Move guest to another room/,
  )
})
test('a guest move may return to the operational room record while current execution scope stays authoritative', () => {
  const target = '/admin/hospitality/housekeeping/rooms/room?company=other&q=202'
  const back = new URL(
    hospitalityRecordBack(
      `https://hotel.test/admin/hospitality/reservations/one?company=hotel&branches=visible&lang=en&returnTo=${encodeURIComponent(target)}`,
      '/admin/hospitality/reservations',
    ),
    'https://hotel.test',
  )
  assert.equal(back.pathname, '/admin/hospitality/housekeeping/rooms/room')
  assert.equal(back.searchParams.get('q'), '202')
  assert.equal(back.searchParams.get('company'), 'hotel')
  assert.equal(back.searchParams.get('branches'), 'visible')
})
test('room suspension times and history use the property timezone and an inclusive final date', () => {
  const block = {
    id: 'block',
    kind: 'oos',
    dateFrom: '2026-10-30',
    dateTo: '2026-10-31',
    plannedBackAt: '2026-10-30T16:30:00Z',
    reason: 'Maintenance',
  }
  const record: RoomOperationsRecord = {
    room: { id: 'r', code: '203', status: 'maintenance', active: true, version: 4, propertyId: 'p' },
    property: { id: 'p', timezone: 'Asia/Ho_Chi_Minh', inspectionRequired: false },
    blocks: [block],
    history: [
      {
        id: 'event',
        action: 'room-block',
        actorId: 'internal-actor',
        actorName: 'Named operator',
        occurredAt: '2026-10-30T16:30:00Z',
        details: {},
      },
    ],
  }
  const html = renderToString(roomOperationsWorkbench(translate, record, source, {}) as never)
  assert.match(html, /11:30\s*PM/)
  assert.ok(!html.includes('2026-10-31'))
  assert.ok(!html.includes('T16:30:00Z'))
  assert.match(html, /Named operator/)
  assert.ok(!html.includes('internal-actor'))
  const selectedRoom = { ...selected, status: 'maintenance', block } as unknown as RoomBoardData['selected']
  const board = render({ ...data, selected: selectedRoom })
  assert.match(board, /11:30\s*PM/)
  assert.ok(!board.includes('T16:30:00Z'))
})
test('legacy room task history prefers the referenced staff display name without exposing an internal identifier', () => {
  const room = { ...selected, active: true } as Parameters<typeof housekeepingRoomDetailScreen>[1]
  const tasks = [
    {
      id: 'task',
      code: 'HK-1',
      propertyId: 'p',
      roomId: 'r',
      taskType: 'daily_clean',
      priority: 'normal',
      state: 'todo',
      requestedAt: '2026-10-30T00:00:00Z',
      assigneeId: 'internal-staff',
      assigneeName: 'Named attendant',
    },
  ]
  const html = renderToString(
    housekeepingRoomDetailScreen(translate, room, tasks, 'en', 'Asia/Ho_Chi_Minh', {}) as never,
  )
  assert.match(html, /Named attendant/)
  assert.ok(!html.includes('internal-staff'))
})
