import type { Message } from '@ketvietlab/ketjs'

// Messages of the pricing concern; the module's messages.ts spreads them into the catalogue.
export const pricingMessages: Record<'vi' | 'en', Record<string, Message>> = {
  vi: {
    'error.pricesLocked': 'Chỉ cập nhật giá cho báo giá chưa khoá; đơn đã xác nhận giữ bảng giá lúc bán.',
    'error.pricelistInvalid': 'Chọn một bảng giá đang dùng, cùng loại tiền với đơn.',
    'error.discountMode': 'Chọn cách giảm giá hợp lệ.',
    'error.discountValue': 'Giá trị giảm phải không âm; phần trăm tối đa 100%.',
    'error.discountTooLarge': 'Khoản giảm không được vượt tiền hàng trước thuế.',
  },
  en: {
    'error.pricesLocked':
      'Only an unlocked quotation can update its prices; a confirmed order keeps the pricelist it was sold under.',
    'error.pricelistInvalid': 'Choose an active pricelist in the order currency.',
    'error.discountMode': 'Choose a valid discount method.',
    'error.discountValue': 'Discount must be non-negative; percentages cannot exceed 100%.',
    'error.discountTooLarge': 'Discount cannot exceed the untaxed merchandise amount.',
  },
}
