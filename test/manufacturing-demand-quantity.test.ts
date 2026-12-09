import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import {
  draftProduction,
  reconcileSaleProductions,
} from '../packages/ketsuite/src/modules/manufacturing/demand.ts'
import { functions } from '../packages/ketsuite/src/modules/manufacturing/functions/index.ts'

// Exercise the demand-to-production boundary separately: saveProduction also normalizes its own
// writer, which would otherwise mask an unsafe String() in the demand service during mutation.
for (const flow of ['draft', 'reconcile'] as const)
  test(`#2130 manufacturing ${flow} passes a canonical decimal to the production writer`, async (t) => {
    const rows: Record<string, Row[]> = {
      'manufacturing.Bom': [{ id: 'bom', productId: 'goods', state: 'active' }],
      'manufacturing.Production':
        flow === 'draft' ? [] : [{ id: 'production', state: 'draft', saleLineId: 'line', productQty: '1' }],
      'product.Product': [{ id: 'goods', templateId: 'template' }],
      'product.Template': [{ id: 'template', uomId: 'kg' }],
      'stock.Location': [{ id: 'stock', usage: 'production' }],
      'sale.Order': [{ id: 'order', state: 'sale' }],
      'sale.OrderLine': [{ id: 'line', productId: 'goods', productUomQty: '0.000000001' }],
    }
    let quantity: unknown
    t.mock.method(functions.saveProduction!, 'handler', async (_ctx: Ctx, args: Row) => {
      quantity = args.productQty
      rows['manufacturing.Production'] = [{ id: 'production', name: 'Production' }]
      return { ok: true, id: 'production' }
    })
    const ctx = {
      scope: { company: 'acme' },
      db: {
        select: async (model: string) => rows[model] ?? [],
        update: async () => {},
      },
    } as unknown as Ctx
    if (flow === 'draft')
      await draftProduction(ctx, {
        id: 'production',
        productId: 'goods',
        quantity: 1e-9,
        locationId: 'stock',
        origin: 'test',
        at: '2030-01-01T00:00:00.000Z',
        extra: {},
      })
    else await reconcileSaleProductions(ctx, 'order')
    assert.equal(quantity, '0.000000001')
  })
