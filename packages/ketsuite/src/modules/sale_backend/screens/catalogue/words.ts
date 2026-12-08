import { matrixMessages } from './matrix-words.ts'

export const catalogueMessages = {
  vi: {
    title: 'Danh mục',
    search: 'Tìm tên, mã hoặc barcode',
    filter: 'Lọc',
    category: 'Nhóm sản phẩm',
    all: 'Tất cả',
    back: 'Về đơn bán',
    previous: 'Trước',
    next: 'Sau',
    quantity: 'Số lượng',
    plus: 'Tăng số lượng',
    minus: 'Giảm số lượng',
    add: 'Thêm',
    readonly: 'Đơn này chỉ xem danh mục.',
    unavailable: 'Chưa có giá',
    empty: 'Không có sản phẩm phù hợp',
    emptyHelp: 'Thử từ khóa khác hoặc bỏ bớt bộ lọc.',
    invalidQuantity: 'Nhập số lượng không âm, dùng dấu chấm cho phần thập phân.',
    refused:
      'Chưa lưu số lượng. Đơn có thể đã thay đổi hoặc số lượng vướng lịch sử giao, hóa đơn, giữ hàng. Kiểm tra lại đơn và số lượng rồi thử lại.',
    connection: 'Chưa xác định được kết quả lưu. Tải lại để kiểm tra đơn trước khi thử tiếp.',
    savedReload: 'Đã lưu số lượng nhưng chưa đọc lại được giá. Tải lại danh mục.',
    reload: 'Tải lại',
    results: 'sản phẩm',
  },
  en: {
    title: 'Catalogue',
    search: 'Find name, code or barcode',
    filter: 'Filter',
    category: 'Product category',
    all: 'All',
    back: 'Back to order',
    previous: 'Previous',
    next: 'Next',
    quantity: 'Quantity',
    plus: 'Increase quantity',
    minus: 'Decrease quantity',
    add: 'Add',
    readonly: 'This order has a read-only catalogue.',
    unavailable: 'Price unavailable',
    empty: 'No matching products',
    emptyHelp: 'Try another search or remove a filter.',
    invalidQuantity: 'Enter a non-negative quantity, using a decimal point.',
    refused:
      'Quantity was not saved. The order may have changed, or delivery, invoice or picked history may prevent this quantity. Review the order and quantity before retrying.',
    connection: 'The save outcome is unknown. Reload to check the order before retrying.',
    savedReload: 'Quantity was saved, but its price could not be refreshed. Reload the catalogue.',
    reload: 'Reload',
    results: 'products',
  },
}

const prefixed = (words: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(words).map(([key, value]) => [`catalogue.${key}`, value]))

/** The matrix dialog's words and the catalogue screen's, which the module keeps under `catalogue.`. */
export const catalogueModuleWords = {
  vi: { ...matrixMessages.vi, ...prefixed(catalogueMessages.vi) },
  en: { ...matrixMessages.en, ...prefixed(catalogueMessages.en) },
}
