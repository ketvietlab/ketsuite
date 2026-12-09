import type { Message } from '@ketvietlab/ketjs'

export const paymentMethodMessages: Record<'vi' | 'en', Record<string, Message>> = {
  vi: {
    'error.paymentMethod.unknown': 'Phương thức thanh toán không hợp lệ.',
    'error.paymentMethod.unconfigured':
      'Kế toán chưa cấu hình phương thức này. Chọn phương thức khác hoặc nhờ kế toán cấu hình trước.',
    'error.paymentMethod.journalMissing': 'Chọn một sổ nhật ký đang dùng.',
    'error.paymentMethod.journalNotLiquidity':
      'Chỉ chọn được sổ tiền mặt hoặc ngân hàng có tài khoản mặc định.',
    'error.paymentMethod.conflict': 'Phương thức vừa được người khác sửa; tải lại rồi thử lại.',
  },
  en: {
    'error.paymentMethod.unknown': 'The payment method is not valid.',
    'error.paymentMethod.unconfigured':
      'Accounting has not set up this method. Choose another method or ask accounting to set it up.',
    'error.paymentMethod.journalMissing': 'Choose an active journal.',
    'error.paymentMethod.journalNotLiquidity': 'Choose a cash or bank journal that has a default account.',
    'error.paymentMethod.conflict': 'Someone else just changed this method; reload and try again.',
  },
}
