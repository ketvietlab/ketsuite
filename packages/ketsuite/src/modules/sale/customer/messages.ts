import type { Message } from '@ketvietlab/ketjs'

// Messages of the customer concern; the module's messages.ts spreads them into the catalogue.
export const customerMessages: Record<'vi' | 'en', Record<string, Message>> = {
  vi: {
    'error.customerMissing': 'Không tìm thấy khách hàng này.',
    'error.customerChanged': 'Hồ sơ khách hàng đã thay đổi. Hãy tải lại trước khi lưu.',
    'error.customerSalesperson': 'Chọn người bán là người dùng đang hoạt động của công ty này.',
    'error.customerPricelist': 'Chọn một bảng giá đang dùng của công ty này.',
    'error.customerPaymentTerm': 'Chọn một điều khoản thanh toán đang dùng của công ty này.',
    'error.customerBuyerTaxKind': 'Chọn cách tính thuế khi bán cho khách này.',
    'error.customerCreditLimit': 'Hạn mức công nợ là số tiền không âm; để trống nếu không giới hạn.',
  },
  en: {
    'error.customerMissing': 'This customer was not found.',
    'error.customerChanged': 'The customer changed. Reload before saving.',
    'error.customerSalesperson': 'Choose an active user of this company as salesperson.',
    'error.customerPricelist': 'Choose an active pricelist of this company.',
    'error.customerPaymentTerm': 'Choose an active payment term of this company.',
    'error.customerBuyerTaxKind': 'Choose how sales to this customer are taxed.',
    'error.customerCreditLimit': 'The credit limit is a non-negative amount; leave it empty for no limit.',
  },
}
