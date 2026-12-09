import type { Message } from '@ketvietlab/ketjs'

// Messages of the variant concern; messages.ts spreads them into the module's catalogue.
export const variantMessages: Record<'vi' | 'en', Record<string, Message>> = {
  vi: {
    'error.variant.stocked':
      '{variant}: còn tồn kho hoặc hàng đang giữ. Xuất hết hoặc chuyển tồn trước khi bỏ biến thể.',
    'error.variant.openDocuments':
      '{variant}: còn trên chứng từ chưa hoàn tất. Hoàn tất hoặc hủy chứng từ trước khi bỏ biến thể.',
    'error.variant.lastActive':
      '{product}: phải còn ít nhất một biến thể đang dùng. Muốn ngừng bán hẳn, hãy lưu trữ sản phẩm.',
    'error.variant.barcodeRepeated': 'Hai biến thể đang trùng barcode.',
    'error.variant.listPrice':
      'Nhập giá bán là số không âm, hoặc để trống để theo giá sản phẩm cộng phụ thu.',
    'error.variant.hsCode': 'Mã HS gồm 4 đến 10 chữ số.',
    'error.variant.gone': 'Biến thể này không còn trên sản phẩm. Tải lại trang rồi sửa lại.',
    'error.variant.patch': 'Thông tin biến thể gửi lên không hợp lệ. Tải lại trang rồi lưu lại.',
    'error.variant.company': 'Chọn công ty trước khi sửa giá vốn hoặc barcode đóng gói của biến thể.',
    'error.variant.barcodeTaken': 'Barcode này đã thuộc sản phẩm khác.',
  },
  en: {
    'error.variant.stocked':
      '{variant}: still has stock or reservations. Issue or move the stock before removing the variant.',
    'error.variant.openDocuments':
      '{variant}: is on a document that is not finished. Complete or cancel it before removing the variant.',
    'error.variant.lastActive':
      '{product}: at least one variant must stay active. To stop selling it entirely, archive the product.',
    'error.variant.barcodeRepeated': 'Two variants have the same barcode.',
    'error.variant.listPrice':
      'Enter the sale price as a number of zero or more, or leave it empty to use the product price plus extras.',
    'error.variant.hsCode': 'An HS code has 4 to 10 digits.',
    'error.variant.gone': 'This variant is no longer on the product. Reload the page and edit it again.',
    'error.variant.patch': 'The variant changes sent were not valid. Reload the page and save again.',
    'error.variant.company': 'Choose a company before editing a variant cost or packaging barcode.',
    'error.variant.barcodeTaken': 'Another product already uses this barcode.',
  },
}
