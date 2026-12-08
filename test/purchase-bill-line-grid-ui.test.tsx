import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  billGridChanges,
  billGridConfig,
  billGridDefinition,
} from '../packages/ketsuite/src/modules/purchase_backend/modal/bill-grid-view.tsx'
import { FAIFO_GRID_NO_CHANGES } from 'faifo-design'
test('bill grid sends only cell edits as exact text and refuses add/delete drafts', () => {
  assert.deepEqual(billGridChanges(FAIFO_GRID_NO_CHANGES), [])
  assert.deepEqual(
    billGridChanges(
      JSON.stringify({
        updated: [{ id: 'line', values: { priceUnit: '9007199254740993.25', quantity: 1.5, discount: 0 } }],
      }),
    ),
    [{ id: 'line', priceUnit: '9007199254740993.25', quantity: '1.5', discount: '0' }],
  )
  assert.equal(billGridChanges('{'), null)
  assert.equal(billGridChanges(JSON.stringify({ updated: [], removed: ['line'] })), null)
  assert.equal(billGridChanges(JSON.stringify({ updated: [], added: [{}] })), null)
  assert.equal(billGridDefinition.commands!.preview!.preview, true)
  assert.equal(billGridDefinition.commands!.save!.fn, 'purchase.applyBillLineGrid')
})
test('bill grid carries drafts and exposes only quantity, price and discount editing', () => {
  const config = billGridConfig({
    data: {
      lang: 'vi',
      match: { status: 'ok', tolerance: null, lines: [], hold: null },
      record: {
        currency: 'VND',
        lines: [
          {
            id: 'line',
            name: 'Item',
            productId: 'product',
            purchaseLineId: 'source',
            quantity: '2',
            priceUnit: '9007199254740993.25',
            discount: '5',
          },
        ],
      },
    },
    id: 'bill',
    kind: 'purchase.billLines',
    creating: false,
    tab: '',
    t: (key) => key,
    outcome: <T,>() => null as T | null,
    fieldError: () => null,
    draftChecked: (_name, _value, fallback = false) => fallback,
    dialog: null,
    href: () => '',
    state: (_key, fallback = '') => fallback,
    busy: false,
    draft: (_name: string, fallback = '') => fallback,
  })
  assert.deepEqual(
    config.columns.filter((c) => c.editable).map((c) => c.key),
    ['quantity', 'priceUnit', 'discount'],
  )
  assert.equal(config.rows[0]!.priceUnit, '9007199254740993.25')
  assert.deepEqual(config.newRows, [])
  assert.equal(config.removable, false)
})
