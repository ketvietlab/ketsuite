export const importMessages = {
  vi: {
    'error.import.empty': 'Dòng {row}, cột {column}: Chưa có dữ liệu nhập.',
    'error.import.bytes': 'Dòng {row}, cột {column}: Dữ liệu vượt quá 256 KiB.',
    'error.import.rows': 'Dòng {row}, cột {column}: Dữ liệu vượt quá 500 dòng.',
    'error.import.quotes': 'Dòng {row}, cột {column}: Dấu ngoặc kép trong ô không hợp lệ.',
    'error.import.duplicateColumn': 'Dòng {row}, cột {column}: Cột bị lặp.',
    'error.import.requiredColumn': 'Dòng {row}, cột {column}: Thiếu cột mã sản phẩm.',
    'error.import.required': 'Dòng {row}, cột {column}: Thiếu giá trị bắt buộc.',
    'error.import.columns': 'Dòng {row}, cột {column}: Có dữ liệu ngoài các cột tiêu đề.',
    'error.import.money': 'Dòng {row}, cột {column}: Giá phải là số không âm.',
    'error.import.attribute': 'Dòng {row}, cột {column}: Thuộc tính phải có dạng Tên:Giá trị, không lặp tên.',
    'error.import.choice': 'Dòng {row}, cột {column}: Không tìm thấy lựa chọn đang hoạt động.',
    'error.import.ambiguous': 'Dòng {row}, cột {column}: Tên khớp nhiều lựa chọn; dùng tên đầy đủ.',
    'error.import.field': 'Dòng {row}, cột {column}: Giá trị không hợp lệ; kiểm tra dữ liệu của sản phẩm.',
    'error.import.permission': 'Dòng {row}, cột {column}: Bạn không có quyền đổi trường này.',
    'error.import.conflict': 'Dòng {row}, cột {column}: Dữ liệu vừa thay đổi; tải lại và thử nhập lại.',
    'error.import.replay': 'Dòng {row}, cột {column}: Bản ghi này đã nhập dữ liệu khác; tạo lần nhập mới.',
    'error.import.company': 'Dòng {row}, cột {column}: Hãy chọn công ty.',
    'error.import.archived': 'Dòng {row}, cột {column}: Sản phẩm đã lưu trữ; khôi phục trước khi sửa.',
    'error.import.combo': 'Dòng {row}, cột {column}: Không nhập sản phẩm combo.',
    'error.import.variant': 'Dòng {row}, cột {column}: Cần xác định đầy đủ tổ hợp biến thể đang hoạt động.',
    'error.import.legacyCode': 'Dòng {row}, cột {column}: Thiếu mã sản phẩm ổn định để xuất và nhập lại.',
    'error.import.stockLocked': 'Dòng {row}, cột {column}: Không đổi giá vốn khi sản phẩm còn tồn kho.',
    'error.import.codeFormat':
      'Dòng {row}, cột {column}: Mã gồm 2–20 chữ cái in hoa, chữ số hoặc dấu gạch ngang.',
    'error.import.codeTaken': 'Dòng {row}, cột {column}: Mã đã được sử dụng.',
    'error.import.barcodeTaken': 'Dòng {row}, cột {column}: Mã vạch đã được sử dụng.',
    'error.import.barcodeInvalid': 'Dòng {row}, cột {column}: Mã vạch không hợp lệ.',
    'error.import.organisationTaxSame':
      'Dòng {row}, cột {column}: Thuế khi bán cho tổ chức phải khác thuế bán của sản phẩm.',
    'error.import.organisationTaxNeedsTax':
      'Dòng {row}, cột {column}: Sản phẩm cần có thuế bán trước khi đặt thuế khi bán cho tổ chức.',
  },
  en: {
    'error.import.empty': 'Row {row}, column {column}: No import data.',
    'error.import.bytes': 'Row {row}, column {column}: Data exceeds 256 KiB.',
    'error.import.rows': 'Row {row}, column {column}: Data exceeds 500 rows.',
    'error.import.quotes': 'Row {row}, column {column}: Invalid quoted cell.',
    'error.import.duplicateColumn': 'Row {row}, column {column}: Duplicate column.',
    'error.import.requiredColumn': 'Row {row}, column {column}: Product code column is required.',
    'error.import.required': 'Row {row}, column {column}: A required value is missing.',
    'error.import.columns': 'Row {row}, column {column}: Data extends beyond the header columns.',
    'error.import.money': 'Row {row}, column {column}: Price must be a non-negative number.',
    'error.import.attribute':
      'Row {row}, column {column}: Use Attribute:Value without repeating an attribute.',
    'error.import.choice': 'Row {row}, column {column}: No active matching choice.',
    'error.import.ambiguous':
      'Row {row}, column {column}: The name matches several choices; use a complete name.',
    'error.import.field': 'Row {row}, column {column}: Invalid value; check the product data.',
    'error.import.permission': 'Row {row}, column {column}: You cannot change this field.',
    'error.import.conflict': 'Row {row}, column {column}: Data changed; reload and retry.',
    'error.import.replay':
      'Row {row}, column {column}: This record already imported different data; start a new import.',
    'error.import.company': 'Row {row}, column {column}: Select a company.',
    'error.import.archived':
      'Row {row}, column {column}: The product is archived; restore it before editing.',
    'error.import.combo': 'Row {row}, column {column}: Combo products cannot be imported.',
    'error.import.variant': 'Row {row}, column {column}: Specify a complete active variant combination.',
    'error.import.legacyCode':
      'Row {row}, column {column}: A stable product code is required for round-trip export.',
    'error.import.stockLocked': 'Row {row}, column {column}: Cost cannot change while physical stock exists.',
    'error.import.codeFormat': 'Row {row}, column {column}: Use 2–20 uppercase letters, digits or hyphens.',
    'error.import.codeTaken': 'Row {row}, column {column}: This code is already in use.',
    'error.import.barcodeTaken': 'Row {row}, column {column}: This barcode is already in use.',
    'error.import.barcodeInvalid': 'Row {row}, column {column}: Invalid barcode.',
    'error.import.organisationTaxSame':
      'Row {row}, column {column}: The tax for organisations must differ from the product’s sales tax.',
    'error.import.organisationTaxNeedsTax':
      'Row {row}, column {column}: The product needs a sales tax before a tax for organisations.',
  },
}
