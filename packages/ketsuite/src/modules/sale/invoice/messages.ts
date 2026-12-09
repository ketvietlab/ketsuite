import type { Message } from '@ketvietlab/ketjs'

// Messages of the invoice concern; the module's messages.ts spreads them into the catalogue.
export const invoiceMessages: Record<'vi' | 'en', Record<string, Message>> = {
  vi: {
    'error.deposit.missing': 'Không tìm thấy đơn hoặc khoản đặt cọc.',
    'error.deposit.reused': 'Mã phiếu thu này đã dùng cho đơn khác.',
    'error.deposit.state': 'Chỉ thu đặt cọc trên báo giá đã gửi hoặc đơn đã xác nhận.',
    'error.deposit.amountOrPercent': 'Nhập số tiền hoặc tỷ lệ phần trăm, không nhập cả hai.',
    'error.deposit.percent': 'Tỷ lệ phải lớn hơn 0 và không quá 100%.',
    'error.deposit.amount': 'Tiền đặt cọc phải là số dương.',
    'error.deposit.exceeds': 'Tổng tiền đặt cọc không được vượt tổng tiền của đơn.',
    'error.deposit.invoice': 'Chọn một hoá đơn bán của đơn này.',
    'error.deposit.invoicePosted': 'Hoá đơn phải được ghi sổ trước khi trừ tiền đặt cọc.',
    'error.deposit.account': 'Phiếu thu và hoá đơn phải cùng tài khoản phải thu.',
    'error.deposit.nothing': 'Không còn gì để trừ: hoá đơn đã thu đủ hoặc tiền cọc đã dùng hết.',
    'error.invoicePolicy.value': 'Chọn theo cấu hình chung, theo số lượng đặt hoặc theo số lượng giao.',
    'error.invoicePolicy.missing': 'Sản phẩm không tồn tại hoặc không còn bán.',
    'error.invoicePolicy.combo': 'Combo xuất hoá đơn theo các món đã chọn, không có chính sách riêng.',
    'error.invoicePolicy.service': 'Dịch vụ luôn xuất hoá đơn theo số lượng đặt.',
    'error.invoicePolicy.changed': 'Sản phẩm vừa được người khác sửa. Mở lại để xem bản mới.',
    'error.invoiceNegative': 'Không thể tạo hóa đơn có tổng âm.',
    'error.invoiceJournal': 'Kế toán cần cấu hình sổ bán hàng. Nếu có nhiều sổ, đặt mã SAL cho sổ mặc định.',
    'error.invoiceAccounts': 'Kế toán cần cấu hình tài khoản doanh thu và phải thu đang hoạt động.',
    'error.invoiceQuantities': 'Kiểm tra số lượng lập hoá đơn. Mỗi dòng phải từ 0 đến số lượng còn lại.',
    'error.invoiceEmpty': 'Nhập số lượng cần lập hoá đơn cho ít nhất một dòng hàng.',
  },
  en: {
    'error.deposit.missing': 'The order or deposit was not found.',
    'error.deposit.reused': 'This receipt id is already used for another order.',
    'error.deposit.state': 'Deposits are collected on sent quotations and confirmed orders only.',
    'error.deposit.amountOrPercent': 'Enter an amount or a percentage, not both.',
    'error.deposit.percent': 'The percentage must be above 0 and at most 100%.',
    'error.deposit.amount': 'The deposit must be a positive amount.',
    'error.deposit.exceeds': "Deposits cannot add up to more than the order's total.",
    'error.deposit.invoice': 'Choose a customer invoice of this order.',
    'error.deposit.invoicePosted': 'Post the invoice before setting a deposit off against it.',
    'error.deposit.account': 'The receipt and the invoice must use the same receivable account.',
    'error.deposit.nothing': 'Nothing left to set off: the invoice is paid or the deposit is used up.',
    'error.invoicePolicy.value': 'Choose the sales settings, ordered quantities or delivered quantities.',
    'error.invoicePolicy.missing': 'The product does not exist or is no longer sold.',
    'error.invoicePolicy.combo': 'A combo is invoiced by its chosen items and has no policy of its own.',
    'error.invoicePolicy.service': 'A service is always invoiced by ordered quantities.',
    'error.invoicePolicy.changed':
      'Someone else just changed this product. Open it again to see the new version.',
    'error.invoiceNegative': 'An invoice cannot have a negative total.',
    'error.invoiceJournal':
      'Accounting must set up a sales journal. If there are several, use SAL for the default.',
    'error.invoiceAccounts': 'Accounting must set up active revenue and receivable accounts.',
    'error.invoiceQuantities':
      'Check the invoice quantities. Each line must be between zero and its remaining quantity.',
    'error.invoiceEmpty': 'Enter a quantity to invoice on at least one item line.',
  },
}
