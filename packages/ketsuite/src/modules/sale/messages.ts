import { catalogueMessages } from './catalogue/messages.ts'
import { collectionMessages } from './collection/messages.ts'
import { configurationMessages } from './configuration/messages.ts'
import { customerMessages } from './customer/messages.ts'
import { deliveryMessages } from './delivery/messages.ts'
import { invoiceMessages } from './invoice/messages.ts'
import { lineMessages } from './line/messages.ts'
import { orderMessages } from './order/messages.ts'
import { pricingMessages } from './pricing/messages.ts'
import { reportMessages } from './report/messages.ts'
import { paymentMethodMessages } from './payment-method/messages.ts'
import { orderPaymentMessages } from './order-payment/messages.ts'
import { tagMessages } from './tag/messages.ts'
import { teamMessages } from './team/messages.ts'
import { warningMessages } from './warning/messages.ts'
import type { Message } from '@ketvietlab/ketjs'

// Shared strings and the assembly of each concern's messages (kept beside its code).
export const messages: Record<string, Record<string, Message>> = {
  vi: {
    ...collectionMessages.vi,
    ...catalogueMessages.vi,
    ...configurationMessages.vi,
    ...customerMessages.vi,
    ...deliveryMessages.vi,
    ...invoiceMessages.vi,
    ...lineMessages.vi,
    ...orderMessages.vi,
    ...pricingMessages.vi,
    ...reportMessages.vi,
    ...paymentMethodMessages.vi,
    ...orderPaymentMessages.vi,
    ...tagMessages.vi,
    ...teamMessages.vi,
    ...warningMessages.vi,
    'error.matrixUnavailable': 'Sản phẩm hoặc biến thể không còn có thể chọn trong lưới.',
    'error.freeLineRequired':
      'Dòng cần số lượng dương và sản phẩm/đơn vị, hoặc diễn giải không quá 500 ký tự nếu không gắn sản phẩm.',
    'error.productRequired': 'Dòng “{name}” cần gắn sản phẩm trước khi xác nhận.',
    'error.configurationChanged': 'Cấu hình bán hàng đã thay đổi. Hãy tải lại.',
    'error.comboUnavailable': 'Combo có lựa chọn không còn sử dụng được.',
    'error.gridTooMany': 'Báo giá chỉ có tối đa 100 dòng.',
    'error.gridHistory': 'Dòng đã có lịch sử kho hoặc hoá đơn nên thao tác này không thay được dòng.',
    'error.lineNotEditable': 'Chỉ sửa dòng trên báo giá chưa khoá do hệ thống này quản lý.',
    'error.orderChanged': 'Đơn đã thay đổi. Vui lòng tải lại trước khi lưu.',
    'error.orderMissing': 'Đơn bán không tồn tại.',
    'error.quantityPositive': 'Số lượng không được âm.',
    'error.quoteFailed': 'Không tính được tiền thuế của đơn.',
    'app.title': 'Bán hàng',
    'app.summary': 'Báo giá, đơn bán, giao hàng và hoá đơn khách hàng.',
    'app.category': 'Bán hàng',
  },
  en: {
    ...collectionMessages.en,
    ...catalogueMessages.en,
    ...configurationMessages.en,
    ...customerMessages.en,
    ...deliveryMessages.en,
    ...invoiceMessages.en,
    ...lineMessages.en,
    ...orderMessages.en,
    ...pricingMessages.en,
    ...reportMessages.en,
    ...paymentMethodMessages.en,
    ...orderPaymentMessages.en,
    ...tagMessages.en,
    ...teamMessages.en,
    ...warningMessages.en,
    'error.matrixUnavailable': 'The product or variant is no longer available in this matrix.',
    'error.freeLineRequired':
      'A line needs a positive quantity and a product/unit, or a description of up to 500 characters without a product.',
    'error.productRequired': 'Line “{name}” needs a product before confirmation.',
    'error.configurationChanged': 'Sales configuration changed. Reload and try again.',
    'error.comboUnavailable': 'The combo contains an unavailable choice.',
    'error.gridTooMany': 'A quotation can hold at most 100 lines.',
    'error.gridHistory': 'These lines have stock or invoice history, so this action cannot replace them.',
    'error.lineNotEditable': 'Only unlocked locally managed quotation lines can be edited.',
    'error.orderChanged': 'The order has changed. Reload before saving.',
    'error.orderMissing': 'The sales order does not exist.',
    'error.quantityPositive': 'Quantity must not be negative.',
    'error.quoteFailed': 'Could not calculate order taxes.',
    'app.title': 'Sales',
    'app.summary': 'Quotations, sales orders, deliveries, and customer invoices.',
    'app.category': 'Sales',
  },
}
