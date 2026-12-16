import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Ctx, Row } from '@faifoapp/ketjs'
import { reportFunctions } from '../packages/ketsuite/src/modules/stock/reports.ts'

test('a receipt prints the shared product code while keeping the picking in the active company', async () => {
  const tables: Record<string, Row[]> = {
    'stock.Picking': [
      { id: 'receipt', companyId: 'office', pickingTypeId: 'incoming-one' },
      { id: 'other-receipt', companyId: 'other', pickingTypeId: 'incoming-two' },
    ],
    'stock.PickingType': [
      { id: 'incoming-one', companyId: 'office', code: 'incoming' },
      { id: 'incoming-two', companyId: 'other', code: 'incoming' },
    ],
    'stock.Move': [
      {
        id: 'receipt-line',
        companyId: 'office',
        pickingId: 'receipt',
        productId: 'paper',
        name: 'Paper',
        productUomId: 'each',
        productUomQty: '2',
      },
    ],
    'product.Product': [{ id: 'paper', defaultCode: 'PAPER-01' }],
    'uom.Unit': [{ id: 'each', name: 'Each' }],
  }
  const ctx = {
    scope: { company: 'office', companies: ['office', 'other'] },
    db: {
      select: async (model: string, where: Row = {}) =>
        (tables[model] ?? []).filter((row) =>
          Object.entries(where).every(([field, value]) => row[field] === value),
        ),
    },
  } as unknown as Ctx

  const { handler } = reportFunctions.getReceiptReport!
  const receipt = (await handler(ctx, { id: 'receipt' })) as Row
  assert.deepEqual(
    (receipt.lines as Row[]).map(({ code, product, uom }) => ({ code, product, uom })),
    [{ code: 'PAPER-01', product: 'Paper', uom: 'Each' }],
  )
  assert.equal(await handler(ctx, { id: 'other-receipt' }), null)
})
