import type { Message } from '@ketvietlab/ketjs'

// Messages of the configuration concern; the module's messages.ts spreads them into the catalogue.
export const configurationMessages: Record<'vi' | 'en', Record<string, Message>> = {
  vi: {
    'error.configuration.validity': 'Hiệu lực báo giá là số ngày nguyên từ 1 đến 365, hoặc để trống.',
    'error.configuration.invoicePolicy': 'Chọn xuất hoá đơn theo số lượng đặt hoặc số lượng giao.',
    'error.configuration.prepayment':
      'Nhập phần trăm trả trước lớn hơn 0 và tối đa 100 khi bật thanh toán trực tuyến.',
  },
  en: {
    'error.configuration.validity': 'Quotation validity is a whole number of days from 1 to 365, or empty.',
    'error.configuration.invoicePolicy': 'Choose invoicing by ordered or by delivered quantities.',
    'error.configuration.prepayment':
      'Enter a prepayment above 0 and at most 100 percent when online payment is on.',
  },
}
