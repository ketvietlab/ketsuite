import assert from 'node:assert/strict'
import { test } from 'node:test'
import { callFn, compose, defineModule, migrateOne, sqliteAdapter } from '@ketvietlab/ketjs'
import type { Adapter, Row } from '@ketvietlab/ketjs'
import {
  collectionSearchFunction,
  hospitalityCollections,
} from '../packages/ketsuite/src/modules/hospitality_core/functions/collection-search.ts'
import { CLEANING_WORKLIST_LIMIT } from '../packages/ketsuite/src/modules/hospitality_core/functions/cleaning-worklist.ts'

const definition = hospitalityCollections.find((item) => item.name === 'searchCleaningTasks')!
const core = defineModule({
  name: 'hospitality_core',
  optional: ['user'],
  models: {
    Property: {
      scope: 'company',
      fields: { id: 'id', name: 'text', code: 'text', branchId: 'text?', timezone: 'text' },
    },
    Room: {
      scope: 'company',
      fields: { id: 'id', propertyId: 'ref:hospitality_core.Property', code: 'text', name: 'text' },
    },
    CleaningTask: {
      scope: 'company',
      fields: {
        id: 'id',
        code: 'text',
        propertyId: 'ref:hospitality_core.Property',
        roomId: 'ref:hospitality_core.Room',
        taskType: 'text',
        state: 'text',
        priority: 'text',
        assigneeId: 'text?',
        requestedAt: 'datetime',
        dueAt: 'datetime?',
        notes: 'text?',
        version: 'int?',
      },
    },
  },
  relations: {
    'hospitality_core.CleaningTask': {
      room: { belongsTo: 'hospitality_core.Room', by: 'roomId' },
      property: { belongsTo: 'hospitality_core.Property', by: 'propertyId' },
    },
  },
  functions: { searchCleaningTasks: collectionSearchFunction(definition) },
})
const users = defineModule({
  name: 'user',
  models: {
    User: { scope: 'shared', fields: { id: 'id', name: 'text', email: 'text?', passwordHash: 'text?' } },
  },
})
const modules = [users, core],
  manifest = compose(modules, { headless: true, companies: true })
const scope = { company: 'acme', branches: ['visible'] }
const at = '2026-10-30T00:00:00Z'
const task = (id: string, values: Row = {}): Row => ({
  id,
  code: id,
  companyId: 'acme',
  propertyId: 'p',
  roomId: 'room-2',
  taskType: 'daily_clean',
  state: 'todo',
  priority: 'normal',
  assigneeId: null,
  requestedAt: at,
  dueAt: '2026-10-30T04:00:00Z',
  notes: null,
  version: 1,
  ...values,
})
async function put(adapter: Adapter, table: string, rows: Row[]) {
  const keys = Object.keys(rows[0]!)
  for (let offset = 0; offset < rows.length; offset += 50) {
    const batch = rows.slice(offset, offset + 50)
    await adapter.run(
      `INSERT INTO ${table} (${keys.map((key) => `"${key}"`).join(',')}) VALUES ${batch.map(() => `(${keys.map(() => '?').join(',')})`).join(',')}`,
      batch.flatMap((row) => keys.map((key) => row[key] ?? null)),
    )
  }
}
async function fixture(
  run: (adapter: Adapter, read: (input?: Row, selected?: typeof scope) => Promise<Row>) => Promise<void>,
) {
  const adapter = sqliteAdapter()
  await adapter.open()
  try {
    await migrateOne(adapter, manifest)
    await put(adapter, 'hospitality_core_property', [
      {
        id: 'p',
        companyId: 'acme',
        code: 'P',
        name: 'Visible',
        branchId: 'visible',
        timezone: 'Asia/Ho_Chi_Minh',
      },
      {
        id: 'hidden',
        companyId: 'acme',
        code: 'H',
        name: 'Hidden',
        branchId: 'hidden',
        timezone: 'Asia/Ho_Chi_Minh',
      },
      {
        id: 'foreign',
        companyId: 'foreign',
        code: 'F',
        name: 'Foreign',
        branchId: 'visible',
        timezone: 'Asia/Ho_Chi_Minh',
      },
    ])
    await put(adapter, 'hospitality_core_room', [
      { id: 'room-2', companyId: 'acme', propertyId: 'p', code: '2', name: 'Phòng hai' },
      { id: 'room-10', companyId: 'acme', propertyId: 'p', code: '10', name: 'Phòng mười' },
      { id: 'room-101', companyId: 'acme', propertyId: 'p', code: '101', name: 'Phòng 101' },
      { id: 'room-hidden', companyId: 'acme', propertyId: 'hidden', code: 'SECRET', name: 'Phòng bí mật' },
    ])
    await put(adapter, 'user_user', [
      { id: 'a', name: 'Nguyễn Đan', email: 'PRIVATE_EMAIL', passwordHash: 'PRIVATE_HASH' },
      { id: 'b', name: 'Trần Bình', email: 'PRIVATE_EMAIL', passwordHash: 'PRIVATE_HASH' },
      { id: 'hidden-person', name: 'PRIVATE_USER', email: 'PRIVATE_EMAIL', passwordHash: 'PRIVATE_HASH' },
    ])
    await put(adapter, 'hospitality_core_cleaning_task', [
      task('turn', { taskType: 'checkout_clean', assigneeId: 'a' }),
      task('working', { roomId: 'room-10', state: 'in_progress', assigneeId: 'b' }),
      task('pending', { roomId: 'room-101', taskType: 'maintenance', notes: 'Literal %_ work note' }),
      task('closed', { taskType: 'checkout_clean', state: 'done', assigneeId: 'a' }),
      task('hidden-task', { propertyId: 'hidden', roomId: 'room-hidden', assigneeId: 'hidden-person' }),
      task('foreign-task', {
        companyId: 'foreign',
        propertyId: 'foreign',
        roomId: 'room-hidden',
        assigneeId: 'hidden-person',
      }),
    ])
    const read = async (input: Row = {}, selected = scope) =>
      (await callFn('hospitality_core.searchCleaningTasks', input, { adapter, manifest, scope: selected }))
        .value as Row
    await run(adapter, read)
  } finally {
    await adapter.close()
  }
}

test('cleaning worklist orders readiness and actual numeric room codes with stable bounded pages and staff/deadline facts', async () =>
  fixture(async (_adapter, read) => {
    const page = await read({ pageSize: 2 })
    assert.deepEqual(
      (page.rows as Row[]).map((row) => row.id),
      ['turn', 'working'],
    )
    assert.equal(page.total, 4)
    assert.equal(page.pages, 2)
    assert.equal((page.rows as Row[])[0]!.assigneeName, 'Nguyễn Đan')
    assert.equal(Date.parse(String((page.rows as Row[])[0]!.dueAt)), Date.parse('2026-10-30T04:00:00Z'))
    const next = await read({ pageSize: 2, page: 2 })
    assert.deepEqual(
      (next.rows as Row[]).map((row) => row.id),
      ['pending', 'closed'],
    )
    const room = await read({ sort: 'room', pageSize: 25 })
    assert.deepEqual(
      (room.rows as Row[]).map((row) => (row.room as Row).code),
      ['2', '2', '10', '101'],
    )
    const reversed = await read({ sort: 'room', direction: 'desc', pageSize: 1 })
    assert.equal((reversed.rows as Row[])[0]!.id, 'pending')
    assert.doesNotMatch(JSON.stringify(page), /PRIVATE_|passwordHash|email|Literal/)
  }))
test('cleaning search folds Vietnamese staff/room names, matches task labels and treats wildcards literally', async () =>
  fixture(async (_adapter, read) => {
    for (const q of ['nguyen dan', 'phong hai', 'checkout']) {
      const page = await read({ q })
      assert.deepEqual((page.rows as Row[]).map((row) => row.id).sort(), ['closed', 'turn'])
    }
    assert.deepEqual(
      ((await read({ q: '%_' })).rows as Row[]).map((row) => row.id),
      ['pending'],
    )
    assert.equal((await read({ q: 'PRIVATE_USER' })).total, 0)
  }))
test('staff filters and overlapping turnover facets count the scoped book and never expose hidden related rooms', async () =>
  fixture(async (adapter, read) => {
    const staff = await read({ assignee: 'user:a' })
    assert.equal(staff.total, 2)
    assert.equal(((staff.counts as Row).state as Row).turnover, 2)
    assert.equal(((staff.counts as Row).state as Row).done, 1)
    assert.equal(((staff.counts as Row).state as Row).todo, 1)
    assert.deepEqual(((staff.filterOptions as Row).assignees as Row[]).map((row) => row.id).sort(), [
      'unassigned',
      'user:a',
      'user:b',
    ])
    assert.equal((await read({ assignee: 'unassigned' })).total, 1)
    assert.equal((await read({ assignee: 'user: hidden-person' })).total, 0)
    const alias = await read({ state: 'cleaning' })
    assert.equal((alias.query as Row).state, 'in_progress')
    await put(adapter, 'hospitality_core_cleaning_task', [task('legacy', { roomId: 'room-hidden' })])
    const closed = (await read({ q: 'legacy' })).rows as Row[]
    assert.equal(closed[0]!.room, null)
    const both = await read({ q: 'phong bi mat' }, {
      company: 'acme',
      branches: null,
    } as unknown as typeof scope)
    assert.deepEqual(
      (both.rows as Row[]).map((row) => row.id),
      ['hidden-task'],
    )
    assert.equal((await read({ q: 'SECRET' })).total, 0)
    await put(adapter, 'hospitality_core_cleaning_task', [
      task('cross-company-parent', { propertyId: 'foreign', roomId: 'room-2' }),
    ])
    assert.equal(
      (await read({ q: 'cross-company-parent' })).total,
      0,
      'A local company row cannot borrow a foreign property even when branch IDs match',
    )
    assert.equal(
      (
        await read({ q: 'cross-company-parent' }, {
          company: 'acme',
          branches: null,
        } as unknown as typeof scope)
      ).total,
      0,
    )
    await assert.rejects(
      read({}, { company: '', branches: null } as unknown as typeof scope),
      (error: unknown) => (error as { code?: string }).code === 'E_NO_COMPANY_IN_SCOPE',
    )
  }))
test('room-name search streams beyond the first thousand scoped candidates without truncating a later exact match', async () =>
  fixture(async (adapter, read) => {
    await put(adapter, 'hospitality_core_room', [
      ...Array.from({ length: 1005 }, (_, index) => ({
        id: `early-${index}`,
        companyId: 'acme',
        propertyId: 'p',
        code: `E${index}`,
        name: `Early ${String(index).padStart(4, '0')}`,
      })),
      { id: 'late-room', companyId: 'acme', propertyId: 'p', code: '9999', name: 'Phòng ZZZ cuối' },
    ])
    await put(adapter, 'hospitality_core_cleaning_task', [task('late-match', { roomId: 'late-room' })])
    const page = await read({ q: 'zzz cuoi' })
    assert.equal(page.total, 1)
    assert.equal(page.partial, false)
    assert.equal((page.rows as Row[])[0]!.id, 'late-match')
  }))

test('a large cleaning book keeps unfinished work first, reports its bound, and can find a historical task by narrowing search', async () =>
  fixture(async (adapter, read) => {
    const closed = Array.from({ length: CLEANING_WORKLIST_LIMIT + 1 }, (_, index) =>
      task(`BOUND-CLOSED-${String(index).padStart(4, '0')}`, {
        state: 'done',
        requestedAt: new Date(Date.parse(at) + index * 1000).toISOString(),
      }),
    )
    await put(adapter, 'hospitality_core_cleaning_task', [
      ...closed,
      task('BOUND-OPEN-A', { taskType: 'checkout_clean' }),
      task('BOUND-OPEN-B', { state: 'in_progress', roomId: 'room-10' }),
    ])
    const page = await read({ q: 'BOUND', pageSize: 2 })
    assert.equal(page.partial, true)
    assert.equal(page.total, CLEANING_WORKLIST_LIMIT)
    assert.deepEqual(
      (page.rows as Row[]).map((row) => row.id),
      ['BOUND-OPEN-A', 'BOUND-OPEN-B'],
    )
    const historical = await read({ q: 'BOUND-CLOSED-0000' })
    assert.equal(historical.total, 1)
    assert.equal(historical.partial, false)
    assert.equal((historical.rows as Row[])[0]!.id, 'BOUND-CLOSED-0000')
  }))
