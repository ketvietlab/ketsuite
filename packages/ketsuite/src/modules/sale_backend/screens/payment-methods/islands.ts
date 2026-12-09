import { defineRecordModalIsland } from '../../../../ui/record-islands.tsx'
import { PAYMENT_METHOD_KIND } from './paths.ts'

export const salePaymentMethodIslands = {
  'sale.payment-method-modal': defineRecordModalIsland({
    kind: PAYMENT_METHOD_KIND,
    client: 'sale-payment-method-modal.mjs',
    export: 'salePaymentMethodModal',
  }),
}
