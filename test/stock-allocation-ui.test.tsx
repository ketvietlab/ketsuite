import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderToString, type TemplateResult } from '@ketvietlab/ketjs-view'
import {
  allocationGridConfig,
  postedAllocations,
  type ReceiptAllocation,
} from '../packages/ketsuite/src/modules/stock_backend/modal/receipt-allocation.tsx'
import { transferModalDefinition as transfer } from '../packages/ketsuite/src/modules/stock_backend/modal/transfer-view.tsx'

type Row = Record<string, unknown>
const html = (value: unknown) => renderToString(value as TemplateResult)
const t = (key: string) => key
const candidate = (pickingId: string, allocated: string | null, allowance = '3') => ({
  pickingId,
  name: pickingId === 'delivery' ? 'Delivery PCK-9' : pickingId,
  kind: 'outgoing',
  origins: pickingId === 'delivery' ? ['PCK-9'] : [],
  productId: 'goods',
  productName: 'Goods',
  productCode: 'GOODS',
  demand: '3',
  reserved: '0',
  elsewhere: '0',
  allowance,
  allocated,
})
const allocation = (open = true): ReceiptAllocation => ({
  open,
  brings: [{ productId: 'goods', productName: 'Goods', productCode: 'GOODS', quantity: '4' }],
  candidates: open ? [candidate('urgent', null), candidate('delivery', '1')] : [],
  given: open
    ? []
    : [
        {
          pickingId: 'delivery',
          name: 'Delivery PCK-9',
          productName: 'Goods',
          productCode: 'GOODS',
          quantity: '1',
          delivered: '1',
        },
      ],
})
const receipt = (data: Row = {}, permissions: Row = {}) =>
  ({
    kind: 'stock.transfer',
    id: 'in',
    creating: false,
    data: {
      record: { id: 'in', name: 'WH/IN/0001', state: 'confirmed', pickingTypeCode: 'incoming', moves: [] },
      lang: 'en',
      draftId: 'draft-id',
      choices: {},
      permissions,
      allocation: allocation(),
      ...data,
    },
    draft: (_key: string, fallback: string) => fallback,
    draftChecked: (_key: string, _unused: unknown, fallback: boolean) => fallback,
    fieldError: () => undefined,
    t,
    busy: false,
  }) as never

test('K61 the allocation grid posts every candidate, the changed quantity or the saved one, and nothing malformed passes as a list', () => {
  const saved = allocation()
  assert.deepEqual(postedAllocations(saved, ''), [
    { pickingId: 'urgent', productId: 'goods', quantity: '' },
    { pickingId: 'delivery', productId: 'goods', quantity: '1' },
  ])
  assert.deepEqual(
    postedAllocations(saved, JSON.stringify({ updated: [{ id: 'urgent|goods', values: { quantity: 2 } }] })),
    [
      { pickingId: 'urgent', productId: 'goods', quantity: '2' },
      { pickingId: 'delivery', productId: 'goods', quantity: '1' },
    ],
  )
  // Clearing a cell posts blank: the server reads it as no allocation.
  assert.deepEqual(
    (
      postedAllocations(
        saved,
        JSON.stringify({ updated: [{ id: 'delivery|goods', values: { quantity: null } }] }),
      ) as Row[]
    )[1],
    { pickingId: 'delivery', productId: 'goods', quantity: '' },
  )
  // Rows added or removed, an unknown row, broken JSON or no allocation read at all: the server refuses
  // a value that is not a list under the grid.
  for (const raw of [
    JSON.stringify({ added: [{ id: 'x', values: {} }] }),
    JSON.stringify({ removed: ['urgent|goods'] }),
    JSON.stringify({ updated: [{ id: 'other|goods', values: { quantity: 1 } }] }),
    '[]',
    '{',
  ])
    assert.equal(Array.isArray(postedAllocations(saved, raw)), false, raw)
  assert.equal(Array.isArray(postedAllocations(null, '')), false)

  const form = new FormData()
  form.set('allocations', JSON.stringify({ updated: [{ id: 'urgent|goods', values: { quantity: '3' } }] }))
  const input = transfer.commands!.allocate!.input(form, receipt(), {}) as Row
  assert.deepEqual(input, {
    id: 'in',
    allocations: [
      { pickingId: 'urgent', productId: 'goods', quantity: '3' },
      { pickingId: 'delivery', productId: 'goods', quantity: '1' },
    ],
  })
})

test('K61 a receipt shows its Allocation box with the source document, editable only to who may operate', () => {
  const editable = allocationGridConfig(receipt({}, { allocateReceipt: true }), allocation())
  const quantity = editable.columns.find((column) => column.key === 'quantity')!
  assert.equal(quantity.editable, true)
  assert.equal((quantity as Row).maxField, 'allowance')
  assert.equal(editable.readOnly, false)
  assert.equal((editable as Row).name, 'allocations')
  assert.deepEqual(
    editable.rows.map((row) => [row.id, row.operation, row.origin, row.allowance, row.quantity]),
    [
      ['urgent|goods', 'urgent', '', 3, null],
      ['delivery|goods', 'Delivery PCK-9', 'PCK-9', 3, 1],
    ],
  )
  const readOnly = allocationGridConfig(receipt(), allocation())
  assert.equal(readOnly.readOnly, true)
  assert.equal((readOnly as Row).name, undefined)

  const open = html(transfer.body!(receipt({}, { allocateReceipt: true })))
  assert.match(open, /stock_backend\.allocation\.title/u)
  assert.match(open, /stock_backend\.allocation\.save/u)
  assert.doesNotMatch(html(transfer.body!(receipt())), /stock_backend\.allocation\.save/u)
  const none = html(
    transfer.body!(receipt({ allocation: { ...allocation(), candidates: [] } }, { allocateReceipt: true })),
  )
  assert.match(none, /stock_backend\.allocation\.none/u)
  // Done, the receipt lists what it held for each operation.
  const done = html(transfer.body!(receipt({ allocation: allocation(false) })))
  assert.match(done, /stock_backend\.allocation\.delivered/u)
  assert.match(done, /Delivery PCK-9/u)
  // A receipt that read no allocation (a viewer the function refuses) shows no box.
  assert.doesNotMatch(
    html(transfer.body!(receipt({ allocation: null }))),
    /stock_backend\.allocation\.title/u,
  )
})
