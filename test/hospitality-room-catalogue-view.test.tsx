import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderToString } from '@ketvietlab/ketjs-view'
import { catalogueDefinition } from '../packages/ketsuite/src/modules/hospitality_core/records/catalogue-modal.tsx'
import { catalogueRecords } from '../packages/ketsuite/src/modules/hospitality_core/records/config.ts'
import { recordContextRequestHref } from '../packages/ketsuite/src/ui/client/record-runtime.tsx'
import { messages } from '../packages/ketsuite/src/modules/hospitality_core/messages.ts'
import {
  collectionCell,
  collectionHref,
  collectionQueryFromUrl,
  hospitalityCollectionControls,
  type HospitalityCollectionProps,
} from '../packages/ketsuite/src/modules/hospitality_core/collections/view.tsx'

const props: HospitalityCollectionProps = {
  key: 'room-catalogue',
  id: 'rooms',
  source: '/read',
  path: '/admin/hospitality/rooms?company=company&branch=north&lang=en',
  recordPath: '/admin/hospitality/rooms',
  createHref: null,
  roomCatalogue: true,
  query: {
    q: 'King',
    state: 'active',
    sort: 'code',
    direction: 'asc',
    propertyId: 'one',
    roomTypeId: 'king',
    floorId: 'first',
    from: null,
    to: null,
    page: 2,
    pageSize: 25,
    roomCatalogue: true,
  },
  defaultSort: 'code',
  lang: 'en',
  allowed: true,
  columns: [{ key: 'code', field: 'code', label: 'Room', sortable: true }],
  states: [
    { id: 'all', label: 'All' },
    { id: 'active', label: 'Active' },
    { id: 'inactive', label: 'Inactive' },
  ],
  properties: [
    { id: 'one', name: 'First hotel' },
    { id: 'two', name: 'Second hotel' },
  ],
  words: {
    property: 'Property',
    allProperties: 'All properties',
    all: 'All',
    roomType: 'Room type',
    floor: 'Floor',
    chooseProperty: 'Choose a property first',
    unavailableSelection: 'Selection unavailable',
    loading: 'Loading',
    'bed.queen': 'Queen bed',
    'bed.sofa': 'Sofa bed',
  },
}

test('The actual room definition carries its filtered floor and type to the scoped creation context', () => {
  const definition = catalogueDefinition(catalogueRecords.find((item) => item.kind === 'room')!)
  assert.ok('route' in definition.context)
  const source =
    'http://hospitality.local/admin/hospitality/rooms?company=company&branch=north&lang=en&property=one&roomType=king&floor=first&q=9'
  const target = new URL(
    recordContextRequestHref(definition.context.route('new', true), source, definition.context.query),
  )
  assert.equal(target.searchParams.get('floor'), 'first')
  assert.equal(target.searchParams.get('roomType'), 'king')
  assert.equal(target.searchParams.get('property'), 'one')
  assert.equal(target.searchParams.get('branch'), 'north')
  assert.equal(target.searchParams.has('q'), false)
})

test('The actual room status distinguishes dirty/ready rooms and archived usage', () => {
  const definition = catalogueDefinition(catalogueRecords.find((item) => item.kind === 'room')!)
  const status = definition.status!
  const render = (record: Record<string, unknown>) =>
    renderToString(
      status({
        creating: false,
        data: { record },
        t: (key: string) => messages.en[key.replace('hospitality_core.', '')] ?? key,
      } as unknown as Parameters<typeof status>[0]) as never,
    )
  assert.match(render({ active: true, status: 'dirty' }), /data-tone="warning"/)
  assert.match(render({ active: true, status: 'available' }), /data-tone="positive"/)
  const archived = render({ active: false, status: 'dirty' })
  assert.match(archived, /data-tone="neutral"/)
  assert.match(archived, /Inactive/)
  assert.doesNotMatch(archived, />Dirty</)
})

test('Native catalogue query mode survives list navigation and property choices clear dependent filters', () => {
  const query = collectionQueryFromUrl(
    new URL(
      'http://hospitality.local/admin/hospitality/rooms?property=one&roomType=king&floor=first&page=2&state=active',
    ),
    props,
  )
  assert.equal(query.roomCatalogue, true)
  assert.equal(query.roomTypeId, 'king')
  const href = collectionHref(props, query)
  assert.equal(
    new URL(href, 'http://hospitality.local').searchParams.has('roomCatalogue'),
    false,
    'The native read mode belongs to the reader, not mutable URL filters',
  )
  const html = renderToString(hospitalityCollectionControls(props).view())
  assert.match(html, /Room type:/)
  assert.match(html, /Floor:/)
  const links = [...html.matchAll(/href="([^"]+)"/g)].map(
    (match) => new URL(match[1]!.replaceAll('&amp;', '&'), 'http://hospitality.local'),
  )
  const second = links.find((url) => url.searchParams.get('property') === 'two')!
  assert.ok(second)
  for (const key of ['roomType', 'floor', 'page']) assert.equal(second.searchParams.has(key), false, key)
  assert.equal(second.searchParams.get('company'), 'company')
  assert.equal(second.searchParams.get('branch'), 'north')
  assert.equal(second.searchParams.get('q'), 'King')
})

test('Native catalogue bed summaries use localized readable facts and never stringify a JSON object', () => {
  const cell = renderToString(
    collectionCell(
      props,
      props.query,
      {
        key: 'type',
        field: 'roomType.name',
        label: 'Room type',
        secondaryField: 'roomBeds',
        secondaryKind: 'beds',
      },
      {
        roomType: { name: 'Premium King' },
        roomBeds: [
          { type: 'queen', quantity: 2 },
          { type: 'sofa', quantity: 1 },
        ],
      },
    ) as never,
  ).replace(/<!--[\s\S]*?-->/g, '')
  assert.match(cell, /Premium King/)
  assert.match(cell, /2 Queen bed · 1 Sofa bed/)
  assert.doesNotMatch(cell, /\[object Object\]|<form|<input/)
})
