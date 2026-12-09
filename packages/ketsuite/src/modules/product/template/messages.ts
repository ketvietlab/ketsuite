import type { Message } from '@ketvietlab/ketjs'

// Messages of the template concern; messages.ts spreads them into the module's catalogue.
export const templateMessages: Record<'vi' | 'en', Record<string, Message>> = {
  vi: {
    'error.template.money': 'Nhập số tiền không âm.',
    'error.template.saleWarning': 'Cảnh báo khi bán không được quá 300 ký tự.',
    'error.template.saleDelay': 'Số ngày giao cho khách phải là số nguyên từ 0 đến 365.',
    'error.template.compareAt': 'Giá so sánh phải cao hơn giá bán; để trống nếu không giảm giá.',
    'error.template.hsCode': 'Mã HS gồm 4 đến 10 chữ số.',
    'error.template.saleVariantMode': 'Chọn cách nhập biến thể hợp lệ; combo chỉ dùng trên dòng hàng.',
    'error.template.typeLocked': 'Loại sản phẩm cố định sau khi tạo. Tạo sản phẩm mới nếu cần loại khác.',
    'error.template.uomLocked': 'Đơn vị tính cố định sau khi tạo. Tạo sản phẩm mới nếu cần đơn vị khác.',
    'error.template.costPerVariant': 'Sản phẩm có biến thể: nhập giá vốn ở từng biến thể.',
    'error.template.stockLocked':
      'Sản phẩm còn tồn kho hoặc hàng đang giữ. Đưa tồn về 0 trước khi đổi cấu hình kho hoặc giá vốn.',
    'error.template.costPositive': 'Giá vốn phải là số không âm.',
    'error.template.codeRequired': 'Mã sản phẩm không được để trống.',
    'error.template.barcodeFormat': 'Nhập GTIN gồm 8, 12, 13 hoặc 14 chữ số và đúng số kiểm tra GS1.',
    'error.template.barcodeTaken': 'Barcode này đã thuộc một biến thể hoặc đóng gói trong công ty.',
    'error.template.codeFormat': 'Mã gồm 2–20 chữ cái, số hoặc gạch ngang và bắt đầu bằng chữ hoặc số.',
    'error.template.codeTaken': 'Mã này đã được một sản phẩm hoặc biến thể trong công ty sử dụng.',
    'error.template.tracking': 'Chỉ sản phẩm lưu kho mới theo dõi theo lô hoặc số sê-ri.',
    'error.template.measure': 'Nhập số không âm.',
    'error.duplicate.missing': 'Không tìm thấy sản phẩm để nhân bản. Tải lại danh sách.',
    'error.duplicate.taken': 'Bản sao này đã được tạo. Tải lại danh sách sản phẩm.',
  },
  en: {
    'error.template.money': 'Enter a non-negative amount.',
    'error.template.saleWarning': 'The sales warning must not exceed 300 characters.',
    'error.template.saleDelay': 'Customer lead time must be a whole number from 0 to 365 days.',
    'error.template.compareAt':
      'The compare-at price must be above the sale price; leave it empty without a discount.',
    'error.template.hsCode': 'An HS code has 4 to 10 digits.',
    'error.template.saleVariantMode': 'Choose a valid variant entry mode; combos only use order lines.',
    'error.template.typeLocked':
      'A product type is fixed once the product exists. Create a new product for another type.',
    'error.template.uomLocked':
      'A unit of measure is fixed once the product exists. Create a new product for another unit.',
    'error.template.costPerVariant': 'This product has variants: enter the cost on each variant.',
    'error.template.stockLocked':
      'The product has stock or reservations. Clear these positions before changing stock setup or cost.',
    'error.template.costPositive': 'Cost must be a non-negative number.',
    'error.template.codeRequired': 'A product code is required.',
    'error.template.barcodeFormat': 'Enter a GTIN with 8, 12, 13 or 14 digits and a valid GS1 check digit.',
    'error.template.barcodeTaken': 'A variant or packaging in this company already uses this barcode.',
    'error.template.codeFormat':
      'Use 2–20 letters, digits or hyphens for the code, starting with a letter or digit.',
    'error.template.codeTaken': 'A product or variant in this company already uses this code.',
    'error.template.tracking': 'Only a stocked product is tracked by lot or serial number.',
    'error.template.measure': 'Enter a non-negative number.',
    'error.duplicate.missing': 'The product to duplicate was not found. Reload the list.',
    'error.duplicate.taken': 'This copy already exists. Reload the product list.',
  },
}
