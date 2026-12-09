import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Translator } from '@ketvietlab/ketjs'
import { renderToString } from '@ketvietlab/ketjs-view'
import {
  inventoryWorkbenchScreen,
  type InventoryWorkbench,
} from '../packages/ketsuite/src/modules/hospitality_core/screens/inventory-workbench.tsx'
import { inventoryReturnHash } from '../packages/ketsuite/src/modules/hospitality_core/screens/inventory-navigation.ts'

const t = ((key: string) => key) as Translator
const data: InventoryWorkbench = {
  property: { id: 'hotel', name: 'Hotel', active: true, version: 3 },
  today: '2026-10-30',
  from: '2026-10-30',
  to: '2026-11-05',
  days: ['2026-10-30'],
  total: 1,
  page: 2,
  pages: 3,
  roomTypes: [
    {
      id: 'type-one',
      name: 'Type',
      code: 'TYPE',
      physical: 28,
      nights: [
        {
          date: '2026-10-30',
          total: 28,
          sold: 2,
          blocked: 0,
          available: 26,
          totalManual: false,
          minLos: 1,
          maxLos: 30,
          stopSell: false,
          closedToArrival: false,
          closedToDeparture: false,
        },
      ],
    },
  ],
}
const url = new URL(
  'https://hospitality.test/admin/hospitality/inventory?company=one&branches=north&branches=south&lang=en&property=hotel&from=2026-10-30&page=2&dialog=rules&roomType=type-one&date=2026-10-30',
)

test('Inventory native rule save and cancel retain the matrix opener and scoped page', () => {
  const html = renderToString(
    inventoryWorkbenchScreen(t, { locale: 'en' }, data, [{ id: 'hotel', name: 'Hotel' }], true, url),
  )
  assert.match(html, /id="inventory-cell-type-one-2026-10-30"/)
  assert.match(html, /id="inventory-change"/)
  const form = html.match(/<form id="inventory-rules-form"[^>]*>/)?.[0]
  assert.ok(form)
  for (const value of [
    'company=one',
    'branches=north',
    'branches=south',
    'page=2',
    'roomType=type-one',
    'date=2026-10-30',
  ])
    assert.ok(form.includes(value), value)
  assert.match(html, /#inventory-cell-type-one-2026-10-30/)
  assert.equal(inventoryReturnHash(url), '#inventory-cell-type-one-2026-10-30')
  assert.equal(
    inventoryReturnHash(new URL('https://hospitality.test/admin/hospitality/inventory')),
    '#inventory-change',
  )
})

test('Inventory readonly never offers the rule dialog or change links; a writable refusal keeps its draft', () => {
  const readonly = renderToString(
    inventoryWorkbenchScreen(t, { locale: 'en' }, data, [{ id: 'hotel', name: 'Hotel' }], false, url),
  )
  assert.doesNotMatch(readonly, /id="inventory-rules-form"|id="inventory-change"|id="inventory-cell-/)
  const draft = {
    roomTypeId: 'type-one',
    from: '2026-10-30',
    to: '2026-11-05',
    minLos: '3',
    maxLos: '1',
    weekday1: '1',
  }
  const html = renderToString(
    inventoryWorkbenchScreen(t, { locale: 'en' }, data, [{ id: 'hotel', name: 'Hotel' }], true, url, draft, [
      { field: 'minLos', code: 'inventory_los' },
    ]),
  )
  assert.match(html, /id="inventory-minLos"[^>]*value="3"[^>]*aria-invalid="true"/)
  assert.match(html, /id="inventory-maxLos"[^>]*value="1"/)
  assert.match(html, /data-layout="inline"/)
})
