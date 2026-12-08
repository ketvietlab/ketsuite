import type { Message } from '@ketvietlab/ketjs'

// Messages of the warning concern; the module's messages.ts spreads them into the catalogue.
export const warningMessages: Record<'vi' | 'en', Record<string, Message>> = {
  vi: {
    'error.warningLength': 'Cảnh báo không được quá 300 ký tự.',
    'error.warningChanged': 'Cảnh báo đã thay đổi. Tải lại trước khi lưu.',
    'error.warningsDisabled': 'Cấu hình cảnh báo khi bán đang tắt.',
    'error.warningPartner': 'Không tìm thấy khách hàng.',
  },
  en: {
    'error.warningLength': 'The warning must not exceed 300 characters.',
    'error.warningChanged': 'The warning changed. Reload before saving.',
    'error.warningsDisabled': 'Sales warnings are disabled.',
    'error.warningPartner': 'Customer not found.',
  },
}
