import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  postedLineGrid,
  canUseSaleLineGrid,
  saleLineGridConfig,
} from '../packages/ketsuite/src/modules/sale_backend/screens/order/line-grid.tsx'
import { faifoGridOptions } from '#faifo-design/interactions/faifo-grid/index.js'
import { createGridModel } from '#faifo-design/interactions/faifo-grid/model.js'
import { resolveColumn } from '#faifo-design/interactions/faifo-grid/columns.js'
import type { RecordContext } from '../packages/ketsuite/src/ui/client/record-runtime.tsx'
import type { SaleOrderModalData } from '../packages/ketsuite/src/modules/sale_backend/screens/order/page.tsx'

test('D33b confirmed grid adds, removes and reorders, and locks the product of a delivered line only', () => {
  const c = {
    data: {
      record: {
        state: 'sale',
        currency: 'VND',
        lines: [
          {
            id: 'line',
            productId: 'sku',
            productUomId: 'each',
            productUomQty: '2',
            priceUnit: '100',
            qtyDelivered: '3',
            qtyInvoiced: '1',
          },
          { id: 'waiting', productId: 'sku', productUomId: 'each', productUomQty: '1', priceUnit: '100' },
          { id: 'combo', productId: 'set', productUomId: 'each', productUomQty: '1', comboBasePrice: '90' },
        ],
        moves: [{ id: 'move' }],
        invoices: [{ id: 'invoice' }],
      },
      choices: {},
      permissions: { applyLineGrid: true, getLineCosts: true },
      lang: 'en',
    },
    t: (key: string) => key,
    draft: (_key: string, fallback: string) => fallback,
  } as unknown as RecordContext<SaleOrderModalData>
  assert.equal(canUseSaleLineGrid(c), true)
  const config = saleLineGridConfig(c)
  // Mock `applyGridLines` (owner 25/10): the grid of a confirmed order works as a quotation's.
  assert.equal(config.removable, true)
  assert.equal(config.reorderable, true)
  assert.deepEqual(
    config.newRows!.map((kind) => kind.row.displayType),
    [null, 'section', 'note'],
  )
  assert.deepEqual(
    config.rows.map((row) => [row.identityLocked, row.unitLocked]),
    [
      [true, true],
      [false, false],
      [true, true],
    ],
  )
  assert.equal(config.rows[0]!.priceLocked, false)
  assert.equal(config.rows[0]!.priceHistory, true)
  assert.ok(config.columns.some((column) => column.key === 'qtyDelivered' && column.editable === false))
  assert.ok(config.columns.some((column) => column.key === 'qtyInvoiced' && column.editable === false))
  assert.ok(!config.columns.some((column) => column.key === 'margin'))
  assert.ok(28 + config.columns.reduce((sum, column) => sum + Number(column.width), 0) <= 1064)
  c.data.record.locked = true
  assert.equal(canUseSaleLineGrid(c), false)
  c.data.record.locked = false
  c.data.permissions.applyLineGrid = false
  assert.equal(canUseSaleLineGrid(c), false)
})

test('D33b native price submission excludes tier presentation flags while retaining manual price intent', () => {
  const form = new FormData()
  form.set(
    'lines',
    JSON.stringify({
      added: [],
      updated: [
        {
          id: 'line',
          values: { priceAutomatic: false, priceManual: true, priceHistory: true, priceUnit: '123.45' },
        },
      ],
      removed: [],
      order: null,
    }),
  )
  assert.deepEqual(postedLineGrid(form), {
    added: [],
    updated: [{ id: 'line', values: { priceAutomatic: false, priceUnit: '123.45' } }],
    removed: [],
    order: null,
  })
})

// C25 G2: the quantity of a confirmed line says its floor while typing, as the server refuses it on save
// (sale.error.belowSettled): what was delivered or invoiced, whichever is more.
for (const [lang, below] of [
  ['vi', 'Tối thiểu 3'],
  ['en', 'At least 3'],
] as const)
  test(`C25 G2 a confirmed line refuses a quantity below what it delivered or invoiced while typing (${lang})`, () => {
    const lines = [
      {
        id: 'delivered',
        productId: 'sku',
        productUomId: 'each',
        productUomQty: '4',
        priceUnit: '100',
        qtyDelivered: '3',
        qtyInvoiced: '1',
      },
      {
        id: 'invoiced',
        productId: 'sku',
        productUomId: 'each',
        productUomQty: '4',
        priceUnit: '100',
        qtyDelivered: '0',
        qtyInvoiced: '3',
      },
      { id: 'waiting', productId: 'sku', productUomId: 'each', productUomQty: '1', priceUnit: '100' },
      // Ordered 2, delivered 3 (D33 over-delivery): the server takes any quantity from 2 up.
      {
        id: 'over',
        productId: 'sku',
        productUomId: 'each',
        productUomQty: '2',
        priceUnit: '100',
        qtyDelivered: '3',
        qtyInvoiced: '0',
      },
    ]
    const context = (state: string) =>
      ({
        data: {
          record: { state, currency: 'VND', lines },
          choices: {},
          permissions: { applyLineGrid: true },
          lang,
        },
        t: (key: string) => key,
        draft: (_key: string, fallback: string) => fallback,
      }) as unknown as RecordContext<SaleOrderModalData>
    const config = saleLineGridConfig(context('sale'))
    const quantity = faifoGridOptions(config).columns.find((column) => column.key === 'productUomQty')!
    const row = (id: string) => config.rows.find((line) => line.id === id)!
    assert.equal(quantity.validate!(2, row('delivered')), below)
    assert.equal(quantity.validate!(2, row('invoiced')), below)
    assert.equal(quantity.validate!(3, row('delivered')), null)
    assert.equal(quantity.validate!(0, row('waiting')), null)
    assert.equal(quantity.validate!(2.5, row('over')), null)
    assert.equal(quantity.validate!(2, row('over')), null)
    assert.equal(quantity.validate!(1, row('over')), below.replace('3', '2'))
    // A quotation has no floor beyond zero.
    const quotation = saleLineGridConfig(context('draft'))
    const free = faifoGridOptions(quotation).columns.find((column) => column.key === 'productUomQty')!
    assert.equal(free.validate?.(1, quotation.rows.find((line) => line.id === 'delivered')!) ?? null, null)
  })

test('#1815 a new line opens its unit only once a product is picked; a combo item keeps it closed', () => {
  const c = {
    data: {
      record: { state: 'draft', currency: 'VND', lines: [] },
      choices: {},
      permissions: { applyLineGrid: true },
      lang: 'vi',
    },
    t: (key: string) => key,
    draft: (_key: string, fallback: string) => fallback,
  } as unknown as RecordContext<SaleOrderModalData>
  const config = saleLineGridConfig(c)
  const line = { ...config.newRows!.find((kind) => kind.row.displayType === null)!.row, id: 'new' }
  const item = { id: 'item', productId: 'tea', comboParentId: 'set', unitLocked: true, productUomId: 'each' }
  const options = faifoGridOptions({ ...config, rows: [line, item] })
  const grid = createGridModel({
    columns: options.columns.map((column) =>
      resolveColumn(column, { locale: 'vi', currency: 'VND', yes: 'Có', no: 'Không' }),
    ),
    rows: [line, item],
    draftFlags: options.draftFlags,
    createRow: null,
    rowId: (row) => String(row.id),
    rowEditable: () => true,
    rowRemovable: () => true,
    readOnly: false,
    messages: { required: '', belowMin: '', aboveMax: '', conflict: '', removedElsewhere: '' },
  })
  const unit = options.columns.find((column) => column.key === 'productUomId')!
  const opens = (id: string) =>
    typeof unit.editable === 'function' ? unit.editable(grid.entry(id)!.row) : unit.editable
  // No product yet: the unit is closed, so the server never sees a unit without a product.
  assert.equal(opens('new'), false)
  grid.edit([{ id: 'new', key: 'productId', value: 'sku' }], 'edit')
  assert.equal(opens('new'), true)
  // Clearing the product closes it again.
  grid.edit([{ id: 'new', key: 'productId', value: null }], 'edit')
  assert.equal(opens('new'), false)
  // A combo item swaps its product in the grid, and its unit stays the combo's.
  grid.edit([{ id: 'item', key: 'productId', value: 'coffee' }], 'edit')
  assert.equal(opens('item'), false)
})
