import type { Message } from '@ketvietlab/ketjs'

// Messages of the line concern; the module's messages.ts spreads them into the catalogue.
export const lineMessages: Record<'vi' | 'en', Record<string, Message>> = {
  vi: {
    'error.discountLocked': 'Dòng chiết khấu hoặc phần thưởng chỉ được xóa, không sửa tay.',
    'error.matrixInvalid': 'Dữ liệu số lượng biến thể không hợp lệ.',
    'error.matrixChanged': 'Cấu hình biến thể đã thay đổi. Mở lại lưới để tiếp tục.',
    'error.comboItemUnavailable': 'Chọn một món đang bán trong lựa chọn của dòng này.',
    'error.comboChildLocked':
      'Dòng món chỉ được đổi sản phẩm; số lượng, chiết khấu, đơn vị, thuế và giá do combo quyết định.',
    'error.comboHistory':
      'Món đã giao hoặc lập hóa đơn giữ nguyên sản phẩm và giá; không thể xóa hoặc giảm dưới số đã xử lý.',
    'error.lineMissing': 'Dòng sản phẩm không tồn tại.',
    'error.gridInvalid': 'Dữ liệu các dòng không hợp lệ.',
    'error.gridRequired':
      'Dòng hàng cần sản phẩm hoặc mô tả dòng tự do; số lượng không âm. Nhóm hàng và ghi chú cần tên.',
    'error.belowSettled': 'Không giảm số đặt xuống dưới số lượng đã giao hoặc đã lập hoá đơn.',
    'error.confirmedGridIdentity':
      'Dòng này giữ nguyên sản phẩm và đơn vị: dòng combo, hoặc dòng đã lưu của báo giá đã có giao hàng hay hoá đơn.',
    'error.belowSettledNamed':
      'Dòng “{name}”: số lượng không được nhỏ hơn {minimum}, số đã giao hoặc đã lập hoá đơn.',
    'error.lineSettled':
      'Dòng “{name}” đã giao hoặc đã lập hoá đơn nên không xoá hay đổi sản phẩm, đơn vị được.',
    'error.linePicked':
      'Dòng “{name}” đang được lấy hàng trên phiếu xuất. Bỏ số đã lấy trên phiếu trước khi xoá hay đổi sản phẩm.',
    'error.comboItemRemove': 'Món thuộc combo “{name}”: xoá cả dòng combo nếu không bán nữa.',
    'error.gridFields': 'Có trường không được phép sửa trên dòng.',
    'error.gridProductUnit': 'Chọn sản phẩm và đơn vị cho mỗi dòng.',
    'error.gridDecimal': 'Nhập số hợp lệ, không dùng dấu tách hàng nghìn.',
    'error.gridDuplicate': 'Một dòng được gửi nhiều lần.',
    'error.gridOwnership': 'Có dòng không thuộc báo giá này.',
    'error.historyGridStructure':
      'Báo giá đã có giao hàng hoặc hoá đơn: giữ nguyên các dòng đã lưu và thứ tự của chúng, chỉ thêm dòng sản phẩm mới ở cuối.',
    'error.gridOrder': 'Thứ tự dòng không hợp lệ.',
    'error.quotationLocked': 'Chỉ thêm dòng vào báo giá nháp hoặc đã gửi, chưa khoá.',
    'error.productUnavailable': 'Sản phẩm này không còn bán.',
    'error.productNoUnit': 'Sản phẩm chưa có đơn vị tính.',
    'error.unitNotEnabled': 'Đơn vị này không dùng được cho sản phẩm đã chọn.',
    'error.unitNotConvertible': 'Không quy đổi được đơn vị này sang đơn vị của sản phẩm.',
    'error.pricePositive': 'Đơn giá không được âm.',
    'error.discountRange': 'Chiết khấu phải từ 0 đến 100.',
  },
  en: {
    'error.discountLocked': 'Discount and reward lines can be removed but cannot be edited.',
    'error.matrixInvalid': 'The variant quantities are invalid.',
    'error.matrixChanged': 'The variant configuration changed. Reopen the matrix to continue.',
    'error.comboItemUnavailable': 'Select an available item from this line’s choice.',
    'error.comboChildLocked':
      'Only the item can change; quantity, discount, unit, tax and price follow the combo.',
    'error.comboHistory':
      'Delivered or invoiced items retain their product and price; they cannot be deleted or reduced below the processed quantity.',
    'error.lineMissing': 'Product line not found.',
    'error.gridInvalid': 'The line changes are invalid.',
    'error.gridRequired':
      'Lines need a product or a free-line description, with non-negative quantity. Sections and notes need a name.',
    'error.belowSettled': 'The ordered quantity cannot go below what was delivered or invoiced.',
    'error.confirmedGridIdentity':
      'This line keeps its product and unit: a combo line, or a saved line of a quotation with deliveries or invoices.',
    'error.belowSettledNamed':
      'Line “{name}”: the quantity cannot be below {minimum}, already delivered or invoiced.',
    'error.lineSettled':
      'Line “{name}” is delivered or invoiced, so it cannot be removed or change its product or unit.',
    'error.linePicked':
      'Line “{name}” is being picked on its delivery. Clear the picked quantity there before removing it or changing its product.',
    'error.comboItemRemove':
      'This item belongs to the combo “{name}”: remove the combo line if it is no longer sold.',
    'error.gridFields': 'A line contains fields that cannot be edited.',
    'error.gridProductUnit': 'Select a product and unit for each line.',
    'error.gridDecimal': 'Enter a valid number without thousands separators.',
    'error.gridDuplicate': 'A line was submitted more than once.',
    'error.gridOwnership': 'A line does not belong to this quotation.',
    'error.historyGridStructure':
      'This quotation has deliveries or invoices: saved lines and their order stay, and only new product lines are added at the end.',
    'error.gridOrder': 'The line order is invalid.',
    'error.quotationLocked': 'Lines can only be added to an unlocked draft or sent quotation.',
    'error.productUnavailable': 'This product is no longer for sale.',
    'error.productNoUnit': 'This product has no unit of measure.',
    'error.unitNotEnabled': 'This unit is not available for the chosen product.',
    'error.unitNotConvertible': "This unit cannot be converted to the product's unit.",
    'error.pricePositive': 'Unit price cannot be negative.',
    'error.discountRange': 'Discount must be between 0 and 100.',
  },
}
