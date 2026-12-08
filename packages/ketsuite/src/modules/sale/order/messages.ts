import type { Message } from '@ketvietlab/ketjs'

// Messages of the order concern; the module's messages.ts spreads them into the catalogue.
export const orderMessages: Record<'vi' | 'en', Record<string, Message>> = {
  vi: {
    'error.copyConflict': 'Mã bản sao đã được dùng cho thao tác khác.',
    'error.copySource': 'Không thể sao chép đơn này trong công ty hiện tại.',
    'error.orderClosed': 'Đơn đã huỷ nên không đổi kho xuất được.',
    'error.warehouseNotFound': 'Kho không tồn tại hoặc đã ngưng.',
    'error.sameWarehouse': 'Đơn đang xuất từ kho này rồi.',
    'error.fundMissing':
      'Kho chưa gán chi nhánh hoặc chi nhánh chưa có quỹ, nên chưa xuất đơn từ kho này được.',
    'error.collectedOtherBranch':
      'Đơn đã thu tiền vào quỹ của chi nhánh khác kho mới, nên chưa đổi kho được.',
    'error.deliveryStarted': 'Đơn đã soạn hàng, đặt ship hoặc giao một phần nên không đổi kho xuất được.',
    'error.warehouseShort': 'Kho mới không đủ hàng để giữ cho đơn.',
    'error.buyerLocked': 'Chỉ đổi người mua khi đơn còn là báo giá chưa khoá.',
    'error.buyerCustomer': 'Khách hàng không tồn tại.',
    'error.buyerHistory': 'Báo giá đã giao hoặc lập hoá đơn nên không đổi người mua được.',
    'error.channelUnknown': 'Chọn kênh gửi: email hoặc Zalo.',
    'error.quotationEmpty': 'Báo giá cần ít nhất một dòng sản phẩm trước khi gửi.',
    'error.quotationExpired': 'Báo giá đã hết hạn. Sửa hạn và gửi lại.',
    'error.recipientInvalid': 'Người nhận không đúng: cần email, hoặc số điện thoại 8–15 chữ số cho Zalo.',
    'error.messageTooLong': 'Lời nhắn tối đa 2.000 ký tự.',
    'error.consentRequired': 'Khách chưa đồng ý nhận liên hệ; không gửi báo giá qua kênh này.',
  },
  en: {
    'error.copyConflict': 'This copy identifier belongs to another operation.',
    'error.copySource': 'This order cannot be copied in the current company.',
    'error.orderClosed': 'The order is cancelled, so its warehouse cannot change.',
    'error.warehouseNotFound': 'The warehouse does not exist or is archived.',
    'error.sameWarehouse': 'The order already ships from this warehouse.',
    'error.fundMissing':
      'The warehouse has no branch, or its branch no fund, so the order cannot ship from it.',
    'error.collectedOtherBranch':
      "Money for this order sits in another branch's fund than the new warehouse's, so the warehouse cannot change yet.",
    'error.deliveryStarted':
      'Goods are picked, a parcel is booked or part is delivered, so the warehouse cannot change.',
    'error.warehouseShort': 'The new warehouse does not hold enough goods for the order.',
    'error.buyerLocked': 'The buyer changes only while the order is an unlocked quotation.',
    'error.buyerCustomer': 'The customer does not exist.',
    'error.buyerHistory': 'The quotation has deliveries or invoices, so its buyer cannot change.',
    'error.channelUnknown': 'Choose a channel: email or Zalo.',
    'error.quotationEmpty': 'A quotation needs at least one product line before it is sent.',
    'error.quotationExpired': 'The quotation has expired. Change its validity and send it again.',
    'error.recipientInvalid': 'Enter an email address, or a phone number of 8 to 15 digits for Zalo.',
    'error.messageTooLong': 'The message can be up to 2,000 characters.',
    'error.consentRequired':
      'The customer has not agreed to be contacted; the quotation is not sent on this channel.',
  },
}
