import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderToString } from '@ketvietlab/ketjs-view'
import { invoiceDialog } from '../packages/ketsuite/src/modules/sale_backend/screens/order/invoice-preview.tsx'
import type { RecordContext } from '../packages/ketsuite/src/ui/client/record-runtime.tsx'
import type { SaleOrderModalData } from '../packages/ketsuite/src/modules/sale_backend/screens/order/page.tsx'
test('D33 invoice preview distinguishes remaining excess from total historical overdelivery', () => {
  const c = {
    data: {
      lang: 'en',
      permissions: { createOrderInvoice: true },
      record: {
        state: 'sale',
        lines: [
          {
            id: 'partial',
            name: 'Partial invoice',
            invoicePolicy: 'delivery',
            qtyToInvoice: '1',
            qtyOverDelivered: '3',
            qtyOverToInvoice: '1',
            productUomQty: '2',
            productUomName: 'Each',
          },
          {
            id: 'settled',
            name: 'Already invoiced',
            invoicePolicy: 'order',
            qtyToInvoice: '0',
            qtyOverDelivered: '5',
            qtyOverToInvoice: '0',
          },
        ],
      },
    },
    draft: (_name: string, fallback: string) => fallback,
    fieldError: () => undefined,
    t: (key: string, params?: Record<string, unknown>) =>
      params ? `${key}:${params.quantity}/${params.ordered}` : key,
  } as unknown as RecordContext<SaleOrderModalData>
  const view = renderToString(<>{invoiceDialog.view(c)}</>)
  assert.match(view, /Partial invoice/)
  assert.doesNotMatch(view, /Already invoiced/)
  assert.match(view, /invoicePreview.extra:1\/2/)
  assert.doesNotMatch(view, /invoicePreview.extra:3\/2/)
  assert.match(view, /invoicePreview.extraTitle/)
})
