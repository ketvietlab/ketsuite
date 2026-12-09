import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Route, ServeContext } from '@ketvietlab/ketjs'
import { readHospitalityQueueNeighbor } from '../packages/ketsuite/src/modules/hospitality_core/functions/queue-neighbor.ts'

const base = 'http://hospitality.local'
const request = { method: 'GET' } as Parameters<Route>[1]
const list =
  '/admin/hospitality/stay-notices?property=one&q=203&state=ready&sort=createdAt&direction=desc&page=2&pageSize=1'
function reader(pages: Record<number, string[]>, total = 3, allowed = true) {
  const calls: Array<{ fn: string; input: Record<string, unknown>; url: URL }> = []
  const ctx = {
    allows: async () => allowed,
    call: async (fn: string, input: Record<string, unknown>, url: URL) => {
      calls.push({ fn, input, url })
      return {
        rows: (pages[Number(input.page)] ?? []).map((id) => ({ id })),
        total,
        page: input.page,
        pages: Math.ceil(total / Number(input.pageSize)),
        query: input,
      }
    },
  } as unknown as ServeContext
  return { ctx, calls }
}
test('queue navigation crosses one page and preserves canonical filters and repeated execution scope', async () => {
  const { ctx, calls } = reader({ 2: ['current'], 3: ['next'] })
  const current = new URL(list + '&company=company&branch=north&branch=south&lang=en', base)
  const result = await readHospitalityQueueNeighbor(ctx, current, request, 'notice', 'current')
  assert.equal(result?.nextId, 'next')
  assert.equal(calls.length, 2)
  assert.equal(calls[0]!.input.page, 2)
  assert.equal(calls[1]!.input.page, 3)
  const next = new URL(result!.nextHref!, base)
  for (const [key, value] of Object.entries({
    q: '203',
    state: 'ready',
    sort: 'createdAt',
    direction: 'desc',
    property: 'one',
    page: '3',
    pageSize: '1',
    lang: 'en',
    company: 'company',
  }))
    assert.equal(next.searchParams.get(key), value)
  assert.deepEqual(next.searchParams.getAll('branch'), ['north', 'south'])
  assert.equal(next.searchParams.get('record'), 'hospitality.notice:next')
  assert.equal(new URL(result!.listHref, base).searchParams.get('page'), '2')
  assert.match(result!.listHref, /#row=current$/)
})
test('the last record returns to its filtered page without wrapping; a single result has no queue action', async () => {
  const current = new URL(list.replace('page=2', 'page=3'), base)
  const last = reader({ 3: ['current'] })
  const result = await readHospitalityQueueNeighbor(last.ctx, current, request, 'notice', 'current')
  assert.equal(result?.nextId, null)
  assert.equal(result?.nextHref, null)
  assert.equal(last.calls.length, 1)
  const single = reader({ 3: ['current'] }, 1)
  assert.equal(await readHospitalityQueueNeighbor(single.ctx, current, request, 'notice', 'current'), null)
})
test('no collection grant or absent current row never loads the next page', async () => {
  const current = new URL(list, base)
  const denied = reader({ 2: ['current'] }, 3, false)
  assert.equal(await readHospitalityQueueNeighbor(denied.ctx, current, request, 'notice', 'current'), null)
  assert.equal(denied.calls.length, 0)
  const missing = reader({ 2: ['different'] })
  assert.equal(await readHospitalityQueueNeighbor(missing.ctx, current, request, 'notice', 'current'), null)
  assert.equal(missing.calls.length, 1)
})
test('a valid return destination supplies only UI filters; an external destination is ignored', async () => {
  const current = new URL(
    '/admin/hospitality/stay-notices/current/record-context?company=own&branch=north',
    base,
  )
  current.searchParams.set('returnTo', list + '&company=foreign&branch=hidden&branch=other')
  const valid = reader({ 2: ['current'], 3: ['next'] })
  const result = await readHospitalityQueueNeighbor(valid.ctx, current, request, 'notice', 'current')
  const next = new URL(result!.nextHref!, base)
  assert.equal(next.searchParams.get('company'), 'own')
  assert.deepEqual(next.searchParams.getAll('branch'), ['north'])
  assert.equal(valid.calls[0]!.url, current)
  current.searchParams.set('returnTo', 'https://untrusted.invalid' + list)
  const invalid = reader({ 1: ['current', 'next'] }, 2)
  await readHospitalityQueueNeighbor(invalid.ctx, current, request, 'notice', 'current')
  assert.equal(invalid.calls[0]!.input.q, '')
  assert.equal(invalid.calls[0]!.input.page, 1)
})
test('housekeeping next opens the native checklist with the correct filtered return page', async () => {
  const current = new URL(
    '/admin/hospitality/housekeeping/tasks/current?company=own&branch=north&lang=en',
    base,
  )
  current.searchParams.set(
    'returnTo',
    '/admin/hospitality/housekeeping?q=urgent&state=in_progress&assignee=user%3Astaff&pageSize=1&page=1',
  )
  const { ctx, calls } = reader({ 1: ['current'], 2: ['next'] }, 2)
  const result = await readHospitalityQueueNeighbor(
    ctx,
    current,
    request,
    'cleaningTask',
    'current',
    'workspace',
  )
  const next = new URL(result!.nextHref!, base)
  assert.equal(next.pathname, '/admin/hospitality/housekeeping/tasks/next')
  assert.equal(calls[0]!.fn, 'hospitality_core.searchCleaningTasks')
  const back = new URL(next.searchParams.get('returnTo')!, base)
  assert.equal(back.searchParams.get('q'), 'urgent')
  assert.equal(back.searchParams.get('page'), '2')
  assert.equal(back.searchParams.get('state'), 'in_progress')
  assert.equal(back.searchParams.get('assignee'), 'user:staff')
  assert.equal(calls[0]!.input.assignee, 'user:staff')
  assert.equal(back.hash, '#row=next')
})
