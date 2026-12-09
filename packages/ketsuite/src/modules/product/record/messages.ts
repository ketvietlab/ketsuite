import type { Message } from '@ketvietlab/ketjs'

// Messages of the record concern; messages.ts spreads them into the module's catalogue.
export const recordMessages: Record<'vi' | 'en', Record<string, Message>> = {
  vi: {
    'error.archive.inUse':
      'Sản phẩm còn trên báo giá hoặc phiếu kho chưa hoàn tất. Hoàn tất hoặc bỏ sản phẩm khỏi chứng từ trước khi lưu trữ.',
    'error.archive.conflict': 'Sản phẩm đã thay đổi. Tải lại trước khi đổi trạng thái.',
    'error.archive.missing': 'Không tìm thấy sản phẩm.',
    'error.archive.selection': 'Chọn từ 1 đến 100 sản phẩm.',
    'error.archive.reason': 'Nhập lý do lưu trữ (1–500 ký tự).',
  },
  en: {
    'error.archive.inUse':
      'The product is on an open quotation or stock operation. Complete it or remove the product before archiving.',
    'error.archive.conflict': 'The product changed. Reload before changing its status.',
    'error.archive.missing': 'Product not found.',
    'error.archive.selection': 'Select 1 to 100 products.',
    'error.archive.reason': 'Enter an archive reason (1–500 characters).',
  },
}
