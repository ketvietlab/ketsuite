const errors = {
  claimOpen: [
    'Vận đơn đang có khiếu nại mất/hư: tiền thu hộ và tiền ứng của vận đơn giữ nguyên cho tới khi khiếu nại được xử lý.',
    'This shipment has an open lost or damaged claim: its COD and advance stay as they are until the claim is handled.',
  ],
  useWorkflow: [
    'Chứng từ thuộc luồng thu tiền. Gỡ đối soát, đảo phiếu nộp hoặc đổi COD tại màn nghiệp vụ để cập nhật đồng bộ.',
    'This entry belongs to Collections. Reverse its bank match or hand-in, or correct COD in the owning workflow.',
  ],
  proof: [
    'Chọn ảnh PNG, JPEG, WebP hoặc PDF của khoản thu này.',
    'Choose a PNG, JPEG, WebP or PDF attached to this collection.',
  ],
  shipment: [
    'Chọn vận đơn chưa giao xong của cùng đơn bán và quỹ.',
    'Choose an open shipment belonging to the same order and fund.',
  ],
  duplicateBank: [
    'Đã có khai báo cùng đơn, tài khoản, ngày, số tiền và mã tham chiếu. Nếu là lần chuyển khác, nhập mã tham chiếu riêng.',
    'A declaration already exists for this order, bank, date, amount and reference. For a separate transfer, enter its own reference.',
  ],
  useCollections: [
    'Quỹ chi nhánh đã được cấu hình. Dùng màn Thu tiền và đối soát để ghi nhận khoản thu.',
    'Branch funds are configured. Use Collections and reconciliation to record this receipt.',
  ],
  changed: ['Dữ liệu vừa thay đổi. Tải lại trước khi lưu.', 'The record changed. Reload before saving.'],
  fund: [
    'Chọn quỹ đang hoạt động trong chi nhánh bạn được phép dùng.',
    'Choose an active fund in an authorized branch.',
  ],
  missing: ['Không tìm thấy chứng từ.', 'Document not found.'],
  reused: [
    'Mã yêu cầu này đã được dùng với nội dung khác.',
    'This request ID was already used with different content.',
  ],
  amount: [
    'Nhập số tiền dương, đúng số lẻ của loại tiền.',
    'Enter a positive exact amount in the currency precision.',
  ],
  date: ['Ngày chứng từ không hợp lệ.', 'Invalid document date.'],
  configuration: [
    'Kiểm tra sổ quỹ và các tài khoản kế toán cùng công ty.',
    'Check the cash journal and accounts in the active company.',
  ],
  fundInUse: [
    'Quỹ đã có giao dịch. Không đổi tài khoản của quỹ đang sử dụng.',
    'This fund has transactions; its accounts cannot be changed.',
  ],
  order: [
    'Chỉ thu trên báo giá đã gửi hoặc đơn đã xác nhận của công ty này.',
    'Collect only on a sent quotation or confirmed order in this company.',
  ],
  exceeds: [
    'Số tiền vượt số còn được thu hoặc số tiền đang giữ.',
    'The amount exceeds the remaining collection or custody balance.',
  ],
  method: ['Cách thu không được hỗ trợ.', 'Unsupported collection method.'],
  custodian: ['Chọn nhân viên đang hoạt động trong công ty.', 'Choose an active employee in this company.'],
  bank: [
    'Chọn tài khoản ngân hàng công ty đang hoạt động và đúng loại tiền.',
    'Choose an active company bank account in the correct currency.',
  ],
  settled: [
    'Chứng từ đã ghi nhận hoặc đối soát. Xử lý chứng từ liên quan trước.',
    'The document is already recorded or reconciled. Resolve linked documents first.',
  ],
  reason: ['Nhập lý do xử lý.', 'Enter a reason.'],
  posting: [
    'Không thể ghi sổ. Kiểm tra cấu hình và chứng từ kế toán.',
    'Unable to post. Check accounting configuration and documents.',
  ],
  periodLocked: [
    'Kỳ kế toán đã khóa. Nhờ kế toán xử lý trước khi tiếp tục.',
    'The accounting period is locked. Ask Accounting to resolve it first.',
  ],
  bankTransaction: [
    'Chỉ dùng giao dịch báo Có đã hạch toán từ ngân hàng và chưa đối soát.',
    'Use an unreconciled, posted incoming bank transaction.',
  ],
  allocation: [
    'Kiểm tra các khoản phân bổ: không lặp, đúng quỹ/người giữ và chưa nộp phiếu khác.',
    'Check allocations: unique items, same fund/custodian, and not reserved by another hand-in.',
  ],
  bankTotal: [
    'Tổng phân bổ phải bằng số tiền ngân hàng báo Có.',
    'Allocations must equal the incoming bank transaction amount.',
  ],
  statementBlocked: [
    'Vận đơn đã có trong bảng kê COD. Gỡ đối soát hoặc hủy bảng kê trước khi đổi cách thu.',
    'This shipment is on a COD statement. Undo settlement or cancel the statement before changing collection mode.',
  ],
  handinBlocked: [
    'Tiền đã có phiếu nộp. Xử lý hoặc đảo phiếu nộp trước khi đổi cách thu COD.',
    'A cash hand-in exists. Resolve or reverse it before changing COD collection mode.',
  ],
} as const
export const collectionMessages = {
  vi: Object.fromEntries(Object.entries(errors).map(([key, words]) => [`collection.error.${key}`, words[0]])),
  en: Object.fromEntries(Object.entries(errors).map(([key, words]) => [`collection.error.${key}`, words[1]])),
}
