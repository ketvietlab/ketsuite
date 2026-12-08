import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderToString } from '@ketvietlab/ketjs-view'
import { messages } from '../packages/ketsuite/src/modules/hospitality_core/messages.ts'
import { collectionPages } from '../packages/ketsuite/src/modules/hospitality_core/screens/collection-page.tsx'
import { catalogueDefinition } from '../packages/ketsuite/src/modules/hospitality_core/records/catalogue-modal.tsx'
import { catalogueRecords } from '../packages/ketsuite/src/modules/hospitality_core/records/config.ts'
import { recordContextRequestHref } from '../packages/ketsuite/src/ui/client/record-runtime.tsx'
import {
  collectionCell,
  collectionHref,
  collectionQueryFromUrl,
  collectionRecordHref,
  hospitalityCollectionControls,
  type Column,
  type HospitalityCollectionProps,
} from '../packages/ketsuite/src/modules/hospitality_core/collections/view.tsx'

const definition = collectionPages.find((item) => item.id === 'housekeeping')!
const props: HospitalityCollectionProps = {
  key: 'cleaning-list',
  id: 'housekeeping',
  source: '/read',
  path: '/admin/hospitality/housekeeping?company=own&branch=north&lang=en',
  recordPath: '/admin/hospitality/housekeeping',
  recordKind: 'hospitality.cleaningTask',
  createHref: null,
  cleaningQueue: true,
  defaultSort: 'attention',
  lang: 'en',
  allowed: true,
  columns: definition.columns,
  sorts: definition.sorts,
  states: [
    { id: 'all', label: 'All' },
    { id: 'in_progress', label: 'In progress' },
  ],
  properties: [
    { id: 'one', name: 'One' },
    { id: 'two', name: 'Two' },
  ],
  query: {
    q: '',
    state: 'all',
    sort: 'attention',
    direction: 'asc',
    propertyId: 'one',
    roomTypeId: null,
    floorId: null,
    from: null,
    to: null,
    page: 1,
    pageSize: 25,
    assignee: null,
  },
  words: {
    property: 'Property',
    allProperties: 'All properties',
    all: 'All',
    cleaningStaff: 'Assigned staff',
    cleaningUnassigned: 'Unassigned',
    unavailableSelection: 'Unavailable selection',
    'empty.staff.unassigned': 'Unassigned',
    'empty.staff.unavailable': 'Staff information unavailable',
  },
}
test('the actual housekeeping collection exposes staff/deadline facts and canonical staff/room-order links', () => {
  assert.equal(definition.cleaningQueue, true)
  assert.ok(definition.columns.some((column) => column.field === 'assigneeName'))
  assert.ok(definition.columns.some((column) => column.field === 'dueAt' && column.sortable))
  const query = collectionQueryFromUrl(
    new URL(
      'http://local/admin/hospitality/housekeeping?q=phong&property=one&assignee=user%3Aa&state=in_progress&sort=room&page=2&pageSize=1',
    ),
    props,
  )
  assert.equal(query.assignee, 'user:a')
  assert.equal(query.sort, 'room')
  const href = new URL(collectionHref(props, query), 'http://local')
  assert.equal(href.searchParams.get('company'), 'own')
  assert.equal(href.searchParams.get('branch'), 'north')
  assert.equal(href.searchParams.get('assignee'), 'user:a')
  const record = new URL(collectionRecordHref(props, query, { id: 'task' }), 'http://local')
  assert.equal(record.searchParams.get('assignee'), 'user:a')
  assert.equal(record.searchParams.get('page'), '2')
  assert.equal(record.searchParams.get('record'), 'hospitality.cleaningTask:task')
})
test('staff/deadline cells keep distinct empty states and use the property timezone', () => {
  const staff: Column = {
      ...definition.columns.find((column) => column.key === 'staff')!,
      emptyField: 'assigneeState',
    },
    due: Column = definition.columns.find((column) => column.field === 'dueAt')!
  const text = (column: Column, row: Record<string, unknown>) =>
    renderToString(collectionCell(props, props.query, column, row) as never).replace(/<!--[\s\S]*?-->/g, '')
  assert.match(text(staff, { assigneeName: 'Nguyễn Đan' }), /Nguyễn Đan/)
  assert.match(text(staff, { assigneeName: null, assigneeState: 'unassigned' }), /Unassigned/)
  assert.match(
    text(staff, { assigneeName: null, assigneeState: 'unavailable' }),
    /Staff information unavailable/,
  )
  const formatted = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Pacific/Honolulu',
  }).format(new Date('2026-10-30T04:00:00Z'))
  assert.ok(
    text(due, { dueAt: '2026-10-30T04:00:00Z', property: { timezone: 'Pacific/Honolulu' } }).includes(
      formatted,
    ),
  )
})
test('property changes clear the old staff narrowing, while the record context keeps it across modal navigation', () => {
  const query = { ...props.query, assignee: 'user:a', page: 2 }
  const html = renderToString(hospitalityCollectionControls({ ...props, query }).view())
  assert.match(html, /Assigned staff/)
  const links = [...html.matchAll(/href="([^"]+)"/g)].map(
    (match) => new URL(match[1]!.replaceAll('&amp;', '&'), 'http://local'),
  )
  const other = links.find((url) => url.searchParams.get('property') === 'two')!
  assert.ok(other)
  assert.equal(other.searchParams.has('assignee'), false)
  assert.equal(other.searchParams.has('page'), false)
  const modal = catalogueDefinition(catalogueRecords.find((item) => item.kind === 'cleaningTask')!)
  assert.ok('route' in modal.context)
  const context = new URL(
    recordContextRequestHref(
      modal.context.route('task', false),
      'http://local/admin/hospitality/housekeeping?assignee=user%3Aa&pageSize=1&page=2',
      modal.context.query,
    ),
  )
  assert.equal(context.searchParams.get('assignee'), 'user:a')
  assert.equal(context.searchParams.get('page'), '2')
  const actions = modal.actions!
  const reader = {
    id: 'task',
    kind: 'hospitality.cleaningTask',
    creating: false,
    busy: false,
    data: { record: { state: 'done' }, canSave: false, canStart: false, canComplete: false },
    t: (key: string) => messages.en[key.replace('hospitality_core.', '')] ?? key,
  } as unknown as Parameters<typeof actions>[0]
  const readonlyHtml = renderToString(actions(reader) as never)
  assert.match(readonlyHtml, /View task and checklist/)
  assert.match(readonlyHtml, /data-record-leave/)
  assert.match(readonlyHtml, /data-record-return/)
  assert.doesNotMatch(readonlyHtml, /value="(?:save|start|complete)"/)
})
