import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderToString, type TemplateResult } from '@ketvietlab/ketjs-view'
import { postedTransferProducts } from '../packages/ketsuite/src/modules/stock_backend/modal/transfer-products-draft.ts'
import {
  movesInGrid,
  productsCommand,
  productsGridConfig,
  productsInGrid,
} from '../packages/ketsuite/src/modules/stock_backend/modal/transfer-products-grid.tsx'
import { transferModalDefinition as transfer } from '../packages/ketsuite/src/modules/stock_backend/modal/transfer-view.tsx'

type Row = Record<string, unknown>
const html = (value: unknown) => renderToString(value as TemplateResult)
const posted = (changes: Row) =>
  JSON.stringify({ added: [], updated: [], removed: [], order: null, ...changes })
// Goods counts in pieces (a box holds 12); Oil is measured in litres.
const units: Row[] = [
  { id: 'each', name: 'Cái', parentPath: 'each/' },
  { id: 'box', name: 'Hộp 12', parentPath: 'each/box/' },
  { id: 'litre', name: 'Lít', parentPath: 'litre/' },
]
const products: Row[] = [
  { id: 'goods', name: 'Goods · GOODS', uomId: 'each' },
  { id: 'oil', name: 'Oil · OIL', uomId: 'litre' },
]
const lots: Row[] = [
  { id: 'g-old', name: 'G-OLD', productId: 'goods' },
  { id: 'g-new', name: 'G-NEW', productId: 'goods' },
  { id: 'o-1', name: 'O-1', productId: 'oil' },
]
// One product picked from one lot, one held from two lots, and one not reserved yet.
const moves: Row[] = [
  {
    id: 'one',
    name: 'Goods · GOODS',
    productId: 'goods',
    productUomId: 'each',
    productUomQty: '4',
    state: 'assigned',
    lines: [{ id: 'l1', moveId: 'one', quantity: '4', lotId: 'g-old', picked: true }],
  },
  {
    id: 'two',
    name: 'Oil · OIL',
    productId: 'oil',
    productUomId: 'litre',
    productUomQty: '5',
    state: 'assigned',
    lines: [
      { id: 'l2', moveId: 'two', quantity: '2', lotId: 'o-1', picked: true },
      { id: 'l3', moveId: 'two', quantity: '1.5', lotId: null, picked: false },
    ],
  },
  {
    id: 'none',
    name: 'Goods · GOODS',
    productId: 'goods',
    productUomId: 'box',
    productUomQty: '1',
    state: 'confirmed',
    lines: [],
  },
]
const all = {
  savePickingLines: true,
  saveMoveLine: true,
  addMove: true,
  addMoves: true,
  validatePicking: true,
}
const context = (data: Row = {}, extra: Row = {}) =>
  ({
    kind: 'stock.transfer',
    id: 't1',
    creating: false,
    data: {
      record: { id: 't1', name: 'WH/OUT/0001', state: 'assigned', moves },
      permissions: all,
      choices: { products, units, lots },
      draftId: 'draft-id',
      ...data,
    },
    draft: (_key: string, fallback: string) => fallback,
    draftChecked: (_key: string, _unused: unknown, fallback: boolean) => fallback,
    fieldError: () => undefined,
    t: (key: string) => key,
    busy: false,
    recordChanged: false,
    ...extra,
  }) as never
const read = (raw: string) => postedTransferProducts(moves, products, raw, (id) => `draft:${id}`)

test('one grid holds each product with what was picked of it: quantity, lot and Picked', () => {
  const grid = productsGridConfig(context())
  assert.deepEqual(
    grid.columns.map((column) => [column.key, column.type, column.editable, column.lockedBy]),
    [
      ['productId', 'select', true, 'saved'],
      ['productUomId', 'select', true, 'saved'],
      ['productUomQty', 'number', true, 'saved'],
      ['quantity', 'number', true, 'lineLocked'],
      ['lotId', 'select', true, 'lotLocked'],
      ['lots', 'text', false, undefined],
      ['picked', 'checkbox', true, 'lineLocked'],
      ['state', 'text', false, undefined],
    ],
  )
  const picked = grid.columns.find((column) => column.key === 'picked')!
  assert.equal(picked.label, 'stock_backend.modal.pickedColumn')
  assert.equal(grid.name, 'products')
  assert.equal(grid.form, 'stock-transfer-products-form')
  const [one, two, none] = grid.rows
  // A product picked from one line edits that line in its row.
  assert.deepEqual(
    [one!.id, one!.productUomQty, one!.quantity, one!.lotId, one!.picked, one!.lineLocked, one!.lotLocked],
    ['one', 4, 4, 'g-old', true, false, false],
  )
  // From two lines it reads their sum and lots, picked only when both are; the detail edits them.
  assert.deepEqual(
    [two!.quantity, two!.lotId, two!.lots, two!.picked, two!.lineLocked],
    [3.5, null, 'O-1 · 2', false, true],
  )
  // Nothing held yet: a quantity typed in makes its first line.
  assert.deepEqual([none!.quantity, none!.picked, none!.lineLocked], [null, false, false])
  // A lot is offered for its product only.
  const lot = grid.columns.find((column) => column.key === 'lotId')!
  assert.deepEqual(lot.optionsBy, {
    field: 'productId',
    values: { goods: ['g-old', 'g-new'], oil: ['o-1'] },
  })
  // No product is picked from several lines: no column for their lots.
  const single = productsGridConfig(context({ record: { id: 't1', state: 'assigned', moves: [moves[0]] } }))
  assert.equal(
    single.columns.some((column) => column.key === 'lots'),
    false,
  )
})

test('a new product sets its unit, takes only units it converts into, and is picked once saved', () => {
  const grid = productsGridConfig(context())
  const unit = grid.columns.find((column) => column.key === 'productUomId')!
  assert.deepEqual(unit.optionsBy, { field: 'productId', values: { goods: ['each', 'box'], oil: ['litre'] } })
  const product = grid.columns.find((column) => column.key === 'productId')!
  assert.deepEqual(product.sets, { goods: { productUomId: 'each' }, oil: { productUomId: 'litre' } })
  assert.deepEqual(product.resets, ['lotId'])
  assert.equal(grid.newRows?.length, 1)
  const row = grid.newRows![0]!.row as Row
  assert.deepEqual(
    [row.saved, row.lineLocked, row.lotLocked, row.picked, row.productUomQty],
    [false, true, true, false, 1],
  )
  assert.equal(grid.newRows![0]!.label, 'stock_backend.modal.addProduct')
  // K21: a sales delivery's products are its order's: nothing to add, what was picked still is entered.
  const bound = productsGridConfig(context({ record: { id: 't1', state: 'assigned', moves, bound: true } }))
  assert.deepEqual(bound.newRows, [])
  assert.equal(bound.readOnly, false)
  assert.equal(bound.rows[0]!.lineLocked, false)
})

test('the transfer page shows one products surface, saved in one command, with the picking detail beside it', () => {
  const body = html(transfer.body!(context()))
  assert.match(body, /<form[^>]*id="stock-transfer-products-form"/)
  assert.equal((body.match(/data-island="backend\.ket-grid"/g) ?? []).length, 1)
  assert.match(body, /stock_backend\.modal\.saveProducts/)
  assert.match(body, /data-record-dialog="picking"/)
  assert.doesNotMatch(
    body,
    /stock_backend\.modal\.picked<|stock-transfer-lines-form|stock-transfer-moves-form/,
  )
  assert.ok(transfer.observeDrafts?.includes('products'))
  assert.equal(productsCommand(context()), 'products')
  // A refused save shows once, above the grid.
  const refused = html(
    transfer.body!(
      context({}, { fieldError: (field: string) => (field === 'products' ? 'phải lớn hơn 0' : undefined) }),
    ),
  )
  assert.match(refused, /phải lớn hơn 0[\s\S]*stock-transfer-products-form/)
  for (const command of ['products', 'addProducts'])
    for (const field of ['quantity', 'productUomQty', 'moveId', 'id'])
      assert.equal(transfer.commands![command]!.issueField!(field, new FormData(), context()), 'products')
  // A reader who only adds products saves them alone; one who adds nothing and picks nothing reads.
  const adder = context({ permissions: { addMove: true, addMoves: true } })
  assert.equal(productsCommand(adder), 'addProducts')
  assert.doesNotMatch(html(transfer.body!(adder)), /data-record-dialog="picking"/)
  for (const reader of [
    context({ permissions: { addMoves: true } }),
    context({ permissions: { validatePicking: true } }),
    context({ record: { id: 't1', state: 'done', moves } }),
  ]) {
    assert.equal(productsInGrid(reader), false)
    const view = html(transfer.body!(reader))
    assert.doesNotMatch(view, /backend\.ket-grid|stock-transfer-products-form/)
    // What each product holds, its lots and whether it was picked, in one table.
    assert.match(view, /Oil · OIL/)
    assert.match(view, /O-1 · 2/)
    assert.match(view, /stock_backend\.modal\.pickedColumn/)
    // Picked when every line is: one lot of Oil is picked, the other not.
    assert.equal(view.match(/G-OLD · 4[\s\S]*?stock_backend\.modal\.(yes|no)/)![1], 'yes')
    assert.equal(view.match(/O-1 · 2[\s\S]*?stock_backend\.modal\.(yes|no)/)![1], 'no')
  }
  assert.deepEqual([movesInGrid(context()), movesInGrid(context({}, { creating: true }))], [true, false])
})

test('the posted grid becomes the lines picked and the products added; anything else sends nothing', () => {
  assert.deepEqual(read(''), { moves: [], lines: [] })
  assert.deepEqual(
    read(
      posted({
        updated: [
          { id: 'one', values: { quantity: 3 } },
          // The first line of a product is picked as its row shows: unticked until the reader ticks it.
          { id: 'none', values: { quantity: 1, lotId: 'g-new' } },
        ],
        added: [{ id: 'new-1', values: { productId: 'oil', productUomId: 'litre', productUomQty: 2 } }],
      }),
    ),
    {
      moves: [
        { id: 'draft:new-1', name: 'Oil · OIL', productId: 'oil', productUomId: 'litre', productUomQty: '2' },
      ],
      lines: [
        {
          id: 'l1',
          moveId: 'one',
          quantity: '3',
          lotId: 'g-old',
          name: '',
          expirationDate: '',
          picked: true,
        },
        {
          id: 'draft:line:none',
          moveId: 'none',
          quantity: '1',
          lotId: 'g-new',
          name: '',
          expirationDate: '',
          picked: false,
        },
      ],
    },
  )
  // Unticking Picked keeps the quantity; an empty quantity is sent empty for the server to refuse.
  assert.deepEqual(
    read(posted({ updated: [{ id: 'one', values: { picked: false, quantity: null } }] }))?.lines,
    [{ id: 'l1', moveId: 'one', quantity: '', lotId: 'g-old', name: '', expirationDate: '', picked: false }],
  )
  for (const raw of [
    'not json',
    '[]',
    posted({ removed: ['one'] }),
    // A product picked from several lines is edited in the picking detail.
    posted({ updated: [{ id: 'two', values: { quantity: 4 } }] }),
    posted({ updated: [{ id: 'gone', values: { quantity: 1 } }] }),
    posted({ updated: [{ id: 'one' }] }),
    posted({ added: [{ id: 'new-1', values: { productUomQty: 1 } }] }),
    posted({ updated: 'one' }),
  ])
    assert.equal(read(raw), null, raw)
  // The save sends the lines, then the products added; with none added the second call is skipped.
  const data = new FormData()
  data.set(
    'products',
    posted({
      updated: [{ id: 'one', values: { picked: false } }],
      added: [{ id: 'new-1', values: { productId: 'goods', productUomId: 'each', productUomQty: 3 } }],
    }),
  )
  const command = transfer.commands!.products!
  assert.equal(command.fn, 'stock.savePickingLines')
  assert.deepEqual(command.input(data, context(), {} as never), {
    id: 't1',
    lines: [
      { id: 'l1', moveId: 'one', quantity: '4', lotId: 'g-old', name: '', expirationDate: '', picked: false },
    ],
  })
  const step = command.also![0]!
  assert.equal(step.fn, 'stock.addMoves')
  assert.equal(step.when!(context(), data), true)
  assert.deepEqual(step.input(data, context(), {} as never), {
    pickingId: 't1',
    moves: [
      {
        id: 'draft-id:new-1',
        name: 'Goods · GOODS',
        productId: 'goods',
        productUomId: 'each',
        productUomQty: '3',
      },
    ],
  })
  data.set('products', posted({ updated: [{ id: 'one', values: { picked: false } }] }))
  assert.equal(step.when!(context(), data), false)
  assert.deepEqual(transfer.commands!.addProducts!.input(data, context(), {} as never), {
    pickingId: 't1',
    moves: [],
  })
  // A malformed grid sends null, which the server refuses by name.
  data.set('products', 'not json')
  assert.deepEqual(command.input(data, context(), {} as never), { id: 't1', lines: null })
  assert.equal(step.when!(context(), data), false)
  assert.deepEqual(transfer.commands!.addProducts!.input(data, context(), {} as never), {
    pickingId: 't1',
    moves: null,
  })
})
