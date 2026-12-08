/** The sales configuration page. */
export const configurationWords = {
  vi: {
    'configuration.warnings': 'Cảnh báo khi bán',
    'configuration.warningsHint': 'Hiện lưu ý của khách hàng và sản phẩm trên đơn bán. Không chặn giao dịch.',
    'configuration.title': 'Cấu hình bán hàng',
    'configuration.requireProduct': 'Bắt buộc sản phẩm',
    'configuration.hint':
      'Khi bật, mọi dòng phải gắn sản phẩm trước khi xác nhận. Báo giá vẫn lưu được dòng tự do.',
    'configuration.quotations': 'Báo giá mới',
    'configuration.orders': 'Đơn đã xác nhận',
    'configuration.validity': 'Hiệu lực báo giá (ngày)',
    'configuration.validityHint': 'Từ 1 đến 365 ngày, tính từ ngày đặt. Để trống: báo giá không có hạn.',
    'configuration.signature': 'Yêu cầu ký trực tuyến',
    'configuration.payment': 'Yêu cầu thanh toán trực tuyến',
    'configuration.prepayment': 'Trả trước (%)',
    'configuration.prepaymentHint': 'Phần trăm tổng tiền khách trả trước khi bật thanh toán trực tuyến.',
    'configuration.newOnly': 'Chỉ áp cho báo giá tạo sau khi lưu; mẫu báo giá giữ giá trị riêng.',
    'configuration.lock': 'Khoá đơn khi xác nhận',
    'configuration.lockHint': 'Đơn đã xác nhận bị khoá ngay; trưởng bán hàng mở khoá khi cần sửa.',
    'configuration.invoicePolicy': 'Xuất hoá đơn hàng hoá theo',
    'configuration.invoicePolicyHint':
      'Mặc định cho hàng hoá chưa đặt riêng; dịch vụ luôn theo số lượng đặt. Báo giá lấy chính sách lúc xác nhận; đơn đã xác nhận giữ chính sách của từng dòng.',
  },
  en: {
    'configuration.warnings': 'Sales warnings',
    'configuration.warningsHint':
      'Show customer and product notes on sales orders without blocking transactions.',
    'configuration.title': 'Sales configuration',
    'configuration.requireProduct': 'Require a product',
    'configuration.hint':
      'When enabled, every line needs a product before confirmation. Quotations may still keep free lines.',
    'configuration.quotations': 'New quotations',
    'configuration.orders': 'Confirmed orders',
    'configuration.validity': 'Quotation validity (days)',
    'configuration.validityHint': 'From 1 to 365 days after the order date. Empty: quotations do not expire.',
    'configuration.signature': 'Ask for an online signature',
    'configuration.payment': 'Ask for an online payment',
    'configuration.prepayment': 'Prepayment (%)',
    'configuration.prepaymentHint':
      'The share of the total the customer pays up front when online payment is on.',
    'configuration.newOnly':
      'Applies to quotations created after saving; quotation templates keep their own values.',
    'configuration.lock': 'Lock orders when confirmed',
    'configuration.lockHint': 'A confirmed order is locked at once; a sales manager unlocks it to edit.',
    'configuration.invoicePolicy': 'Invoice goods by',
    'configuration.invoicePolicyHint':
      "The default for goods without their own policy; services are always invoiced by ordered quantities. A quotation takes the policy in force when confirmed; a confirmed order keeps each line's policy.",
  },
}
