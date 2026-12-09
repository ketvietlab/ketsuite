import { defineRecordPageIsland } from '../../../../ui/record-islands.tsx'

export const orderIslands = {
  // A quotation or order's own page (`/admin/sales/quotations/{id}`, `/admin/sales/orders/{id}`,
  // `new` to create): the server renders the RecordPage loading and the client renders the
  // order (screens/order/page.tsx).
  'sale.order-page': defineRecordPageIsland({
    kind: 'sale.order',
    client: 'sale-order-modal.mjs',
    export: 'saleOrderPage',
  }),
}
