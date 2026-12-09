import type { Message } from '@ketvietlab/ketjs'

// Messages of the packaging concern; messages.ts spreads them into the module's catalogue.
export const packagingMessages: Record<'vi' | 'en', Record<string, Message>> = {
  vi: {
    'error.packagingGrid.invalid': 'Thay đổi đóng gói không hợp lệ. Tải lại và thử lại.',
    'error.packagingGrid.conflict': 'Đóng gói đã thay đổi. Tải lại trước khi lưu.',
    'error.packagingGrid.limit': 'Tối đa 20 dòng đóng gói.',
    'error.packagingGrid.missing': 'Không tìm thấy sản phẩm.',
    'error.packagingGrid.unavailable': 'Chỉ sửa đóng gói của hàng hóa đang dùng.',
    'error.packagingGrid.unit': 'Chọn đơn vị đóng gói đang dùng, cùng cây với đơn vị sản phẩm.',
    'error.packagingGrid.variant': 'Chọn biến thể đang dùng của sản phẩm này.',
    'error.packagingGrid.barcodeVariant': 'Barcode đóng gói phải xác định một biến thể.',
    'error.packagingGrid.overlap': 'Đóng gói không được lặp hoặc chồng phạm vi mọi biến thể.',
    'error.packagingGrid.company': 'Chọn công ty trước khi sửa đóng gói.',
    'error.packaging.notLinked': 'Đơn vị này chưa gắn vào sản phẩm. Tải lại sản phẩm.',
    'error.packaging.barcodeRepeated': 'Hai đơn vị đóng gói đang trùng barcode.',
    'error.packaging.barcodeTaken': 'Barcode này đã thuộc một sản phẩm hoặc đơn vị đóng gói khác.',
  },
  en: {
    'error.packagingGrid.invalid': 'Invalid packaging changes. Reload and try again.',
    'error.packagingGrid.conflict': 'Packagings changed. Reload before saving.',
    'error.packagingGrid.limit': 'Use at most 20 packaging rows.',
    'error.packagingGrid.missing': 'Product not found.',
    'error.packagingGrid.unavailable': 'Only active goods have editable packagings.',
    'error.packagingGrid.unit': 'Choose an active packaging unit in the product’s unit tree.',
    'error.packagingGrid.variant': 'Choose an active variant of this product.',
    'error.packagingGrid.barcodeVariant': 'A packaging barcode must identify one variant.',
    'error.packagingGrid.overlap': 'Packagings cannot repeat or overlap an all-variants scope.',
    'error.packagingGrid.company': 'Select a company before editing packagings.',
    'error.packaging.notLinked': 'This unit is not a packaging of the product. Reload the product.',
    'error.packaging.barcodeRepeated': 'Two packagings have the same barcode.',
    'error.packaging.barcodeTaken': 'Another product or packaging already uses this barcode.',
  },
}
