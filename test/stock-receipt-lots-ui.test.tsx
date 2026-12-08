import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderToString, type TemplateResult } from '@ketvietlab/ketjs-view'
import { transferModalDefinition } from '../packages/ketsuite/src/modules/stock_backend/modal/transfer-view.tsx'
import { pickingGridConfig } from '../packages/ketsuite/src/modules/stock_backend/modal/transfer-grid.tsx'

test('K30 receipt preparation carries quantity, lot name and calendar expiry in the transfer grid', () => {
  const c = {
    kind: 'stock.transfer',
    id: 'receipt',
    data: {
      record: {
        id: 'receipt',
        state: 'assigned',
        moves: [
          {
            id: 'move',
            name: 'Serum',
            receiptLotInput: true,
            productUomQty: '5',
            lines: [
              {
                id: 'line',
                moveId: 'move',
                quantity: '3',
                receiptLotName: 'BATCH-1',
                receiptLotNumber: 'BATCH-1',
                receiptExpiryDate: '2031-01-01',
                picked: true,
              },
            ],
          },
        ],
      },
      choices: {},
      permissions: { savePickingLines: true, prepareReceiptLot: true },
    },
    draft: (_key: string, fallback: string) => fallback,
    fieldError: () => undefined,
    t: (key: string) => key,
    busy: false,
  } as unknown as Parameters<typeof pickingGridConfig>[0]
  const grid = pickingGridConfig(c)
  assert.deepEqual(
    grid.columns.map((column) => column.key),
    ['moveId', 'quantity', 'name', 'expirationDate', 'picked'],
  )
  assert.equal(grid.columns.find((column) => column.key === 'expirationDate')?.type, 'date')
  assert.deepEqual(
    [grid.rows[0]!.quantity, grid.rows[0]!.name, grid.rows[0]!.expirationDate, grid.rows[0]!.receiptLocked],
    [3, 'BATCH-1', '2031-01-01', false],
  )
  assert.equal(grid.locale, 'vi-VN')
  // The calendar and the grid's words follow the page language.
  const page = globalThis as { document?: unknown }
  const previous = page.document
  page.document = { documentElement: { lang: 'en' } }
  try {
    const english = pickingGridConfig(c)
    assert.equal(english.locale, 'en-US')
    assert.deepEqual(english.labels, {})
  } finally {
    if (previous === undefined) delete page.document
    else page.document = previous
  }
})

const rail = (moves: Record<string, unknown>[], kind = 'incoming', lotLinks: Record<string, string> = {}) => {
  const context = {
    creating: false,
    data: {
      kind,
      lotLinks,
      record: { moves },
      choices: {
        units: [
          { id: 'each', name: 'chai' },
          { id: 'box', name: 'hộp' },
        ],
      },
    },
    t: (key: string) => key,
  } as unknown as Parameters<NonNullable<typeof transferModalDefinition.pageAside>>[0]
  const view = transferModalDefinition.pageAside!(context)
  return view ? renderToString(view as TemplateResult) : ''
}

test('K30 receipt rail groups saved lots by product and unit without mixing different units', () => {
  const html = rail([
    {
      productId: 'serum',
      name: 'Serum',
      receiptLotInput: true,
      productUomId: 'each',
      lines: [
        { lotId: 'batch', receiptLotNumber: 'BATCH-1', quantity: '2' },
        { lotId: 'batch', receiptLotNumber: 'BATCH-1', quantity: '3' },
        { lotId: 'batch', receiptLotNumber: 'BATCH-1', quantity: '1', productUomId: 'box' },
        { receiptLotName: 'NEW-LOT', quantity: '4' },
      ],
    },
  ])
  assert.match(html, /stock_backend.transfer.lots/)
  assert.match(html, /BATCH-1 · 5 chai/)
  assert.match(html, /BATCH-1 · 1 hộp/)
  assert.match(html, /NEW-LOT · 4 chai/)
  assert.doesNotMatch(html, /BATCH-1 · 6/)
})

test('K30 receipt rail is absent for untracked receipts and shows an empty state for tracked drafts', () => {
  assert.equal(rail([{ name: 'Untracked', lines: [] }]), '')
  assert.equal(rail([{ receiptLotInput: true, lines: [] }], 'outgoing'), '')
  assert.match(rail([{ receiptLotInput: true, lines: [] }]), /stock_backend.transfer.lotsEmpty/)
})

test('K30 receipt rail links only existing lots authorized by the context', () => {
  const moves = [
    {
      productId: 'serum',
      name: 'Serum',
      receiptLotInput: true,
      productUomId: 'each',
      lines: [
        { lotId: 'known', receiptLotNumber: 'KNOWN', quantity: '2' },
        { receiptLotName: 'DRAFT', quantity: '1' },
      ],
    },
  ]
  const href = '/admin/stock/lots/known?lang=en&company=acme&branch=main'
  const html = rail(moves, 'incoming', { known: href, DRAFT: '/must-not-link-draft' })
  assert.match(html, /href="\/admin\/stock\/lots\/known\?lang=en&amp;company=acme&amp;branch=main"/)
  assert.match(html, /KNOWN · 2 chai/)
  assert.match(html, /DRAFT · 1 chai/)
  assert.doesNotMatch(html, /must-not-link-draft/)
  const refused = rail(moves)
  assert.doesNotMatch(refused, /href=/)
  assert.match(refused, /KNOWN · 2 chai/)
})
