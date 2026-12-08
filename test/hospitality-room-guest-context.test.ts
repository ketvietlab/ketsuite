import assert from 'node:assert/strict'
import { test } from 'node:test'
import { callFn, compose, defineModule, migrateOne, sqliteAdapter } from '@ketvietlab/ketjs'
import type { Adapter, Row } from '@ketvietlab/ketjs'
import { roomGuestContextFunctions } from '../packages/ketsuite/src/modules/hospitality_core/functions/room-guest-context.ts'

const core = defineModule({
  name: 'hospitality_core',
  depends: ['partner'],
  models: {
    Property: { scope: 'company', fields: { id: 'id', branchId: 'text?' } },
    Room: {
      scope: 'company',
      fields: { id: 'id', propertyId: 'ref:hospitality_core.Property', code: 'text' },
    },
    Stay: {
      scope: 'company',
      fields: {
        id: 'id',
        propertyId: 'ref:hospitality_core.Property',
        code: 'text',
        currentRoomId: 'text?',
        partnerId: 'ref:partner.Partner',
        reservationId: 'text?',
        state: 'text',
        checkIn: 'datetime',
        checkOut: 'datetime',
        note: 'text?',
      },
    },
    Reservation: {
      scope: 'company',
      fields: {
        id: 'id',
        propertyId: 'ref:hospitality_core.Property',
        code: 'text',
        stayId: 'text?',
        state: 'text',
        expectedArrivalTime: 'text?',
      },
    },
    RoomAssignment: {
      scope: 'company',
      fields: {
        id: 'id',
        propertyId: 'ref:hospitality_core.Property',
        roomId: 'text',
        stayId: 'text',
        state: 'text',
        startAt: 'datetime',
        endAt: 'datetime?',
      },
    },
  },
  functions: roomGuestContextFunctions,
})
const partner = defineModule({
  name: 'partner',
  models: {
    Partner: { scope: 'company', fields: { id: 'id', name: 'text', email: 'text?' } },
  },
})
const modules = [partner, core],
  manifest = compose(modules, { headless: true, companies: true })
const scope = { company: 'hotel', branches: ['visible'] }
async function put(adapter: Adapter, table: string, row: Row) {
  const keys = Object.keys(row)
  await adapter.run(
    `INSERT INTO ${table} (${keys.map((key) => `"${key}"`).join(',')}) VALUES (${keys.map(() => '?').join(',')})`,
    keys.map((key) => row[key]),
  )
}
async function fixture(
  run: (adapter: Adapter, read: (id?: string, selected?: typeof scope) => Promise<Row>) => Promise<void>,
) {
  const adapter = sqliteAdapter()
  await adapter.open()
  try {
    await migrateOne(adapter, manifest)
    for (const [id, companyId, branchId] of [
      ['p', 'hotel', 'visible'],
      ['hidden', 'hotel', 'hidden'],
      ['foreign', 'other', 'visible'],
    ])
      await put(adapter, 'hospitality_core_property', { id, companyId, branchId })
    for (const [id, propertyId] of [
      ['room', 'p'],
      ['hidden-room', 'hidden'],
      ['broken-parent', 'foreign'],
    ])
      await put(adapter, 'hospitality_core_room', { id, propertyId, companyId: 'hotel', code: id })
    await put(adapter, 'partner_partner', {
      id: 'guest',
      companyId: 'hotel',
      name: 'Nguyễn An',
      email: 'PRIVATE_EMAIL',
    })
    const read = async (id = 'room', selected = scope) =>
      (await callFn('hospitality_core.getRoomGuestContext', { id }, { adapter, manifest, scope: selected }))
        .value as Row
    await run(adapter, read)
  } finally {
    await adapter.close()
  }
}
const stay = (id: string, extra: Row = {}): Row => ({
  id,
  companyId: 'hotel',
  propertyId: 'p',
  code: id,
  currentRoomId: null,
  partnerId: 'guest',
  reservationId: `${id}-booking`,
  state: 'draft',
  checkIn: '2099-01-01T07:00:00Z',
  checkOut: '2099-01-02T05:00:00Z',
  note: 'PRIVATE_DOCUMENT',
  ...extra,
})
async function held(adapter: Adapter, id: string, extra: Row = {}) {
  await put(adapter, 'hospitality_core_room_assignment', {
    id: `hold-${id}`,
    companyId: 'hotel',
    propertyId: 'p',
    roomId: 'room',
    stayId: id,
    state: 'held',
    startAt: '2099-01-01T07:00:00Z',
    endAt: '2099-01-02T05:00:00Z',
    ...extra,
  })
}
async function booking(adapter: Adapter, id: string, extra: Row = {}) {
  await put(adapter, 'hospitality_core_reservation', {
    id: `${id}-booking`,
    companyId: 'hotel',
    propertyId: 'p',
    code: `DP-${id}`,
    stayId: id,
    state: 'confirmed',
    expectedArrivalTime: '15:30',
    ...extra,
  })
}
test('room guest context projects only scoped current occupancy and canonical live holds, without private fields', () =>
  fixture(async (adapter, read) => {
    await put(
      adapter,
      'hospitality_core_stay',
      stay('current', { state: 'checked_in', currentRoomId: 'room' }),
    )
    await booking(adapter, 'current', { state: 'checked_in' })
    await put(adapter, 'hospitality_core_stay', stay('next'))
    await booking(adapter, 'next')
    await held(adapter, 'next')
    for (const [id, extra] of [
      ['foreign', { propertyId: 'hidden' }],
      ['broken', {}],
      ['cancelled', {}],
      ['expired', {}],
    ] as const) {
      await put(adapter, 'hospitality_core_stay', stay(id, extra))
      await booking(
        adapter,
        id,
        id === 'broken' ? { stayId: 'elsewhere' } : id === 'cancelled' ? { state: 'cancelled' } : {},
      )
      await held(adapter, id, id === 'expired' ? { endAt: '2000-01-01T00:00:00Z' } : {})
    }
    const value = await read()
    const rows = value.allocations as Row[]
    assert.deepEqual(
      rows.map((row) => [row.kind, row.code, row.guestName]),
      [
        ['occupied', 'DP-current', 'Nguyễn An'],
        ['arrival', 'DP-next', 'Nguyễn An'],
      ],
    )
    assert.equal(rows[1]!.expectedArrivalTime, '15:30')
    assert.equal(value.partial, false)
    assert.doesNotMatch(JSON.stringify(value), /PRIVATE_|DP-foreign|DP-broken|DP-cancelled|DP-expired/)
  }))
test('room guest context closes hidden rooms, foreign parents and company scope; legacy occupants have no invented reservation', () =>
  fixture(async (adapter, read) => {
    await put(
      adapter,
      'hospitality_core_stay',
      stay('legacy', { state: 'checked_in', currentRoomId: 'room', reservationId: null }),
    )
    assert.equal(((await read()).allocations as Row[])[0]!.reservationId, null)
    for (const id of ['hidden-room', 'broken-parent', 'missing']) assert.equal((await read(id)).room, null)
    assert.equal((await read('room', { company: 'other', branches: ['visible'] })).room, null)
    assert.deepEqual((await read('room', { company: 'hotel', branches: ['hidden'] })).allocations, [])
  }))
test('room guest context bounds held references and reports partial rather than scanning the whole schedule', () =>
  fixture(async (adapter, read) => {
    for (let i = 0; i < 21; i++) {
      const id = `stay-${String(i).padStart(2, '0')}`
      await put(adapter, 'hospitality_core_stay', stay(id))
      await booking(adapter, id)
      await held(adapter, id)
    }
    const value = await read()
    assert.equal((value.allocations as Row[]).length, 20)
    assert.equal(value.partial, true)
  }))
