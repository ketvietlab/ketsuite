import type { RecordDefinition } from '../../../../ui/client/record-runtime.tsx'
import { input } from '../order/shared.tsx'
import type { SaleOrderModalData } from '../order/types.ts'
import { collectPaymentForm, paymentReasonForm, refundPaymentForm } from './form.ts'

export const paymentCommands: NonNullable<RecordDefinition<SaleOrderModalData>['commands']> = {
  collectPayment: {
    fn: 'sale.recordOrderPayment',
    form: collectPaymentForm,
    input: (form, c) => ({
      ...input(form, ['kind', 'basis', 'value', 'method', 'date', 'reference', 'note']),
      id: c.data.draftId,
      orderId: c.id,
    }),
    after: 'reload',
  },
  requestRefund: {
    fn: 'sale.requestOrderRefund',
    form: refundPaymentForm,
    input: (form, c) => ({
      ...input(form, ['sourceId', 'amount', 'method', 'reason']),
      id: c.data.draftId,
      orderId: c.id,
    }),
    after: 'reload',
  },
  cancelPayment: {
    fn: 'sale.cancelOrderPayment',
    form: paymentReasonForm,
    input: (form, c) => ({ ...input(form, ['reason']), id: c.dialog?.params.id }),
    after: 'reload',
  },
  approveRefund: {
    fn: 'sale.approveOrderRefund',
    input: (_form, c) => ({ id: c.dialog?.params.id }),
    after: 'reload',
  },
}
