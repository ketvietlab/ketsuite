/** Payment methods: accounting binds each fixed method to a cash or bank journal. */
export const paymentMethodMessages = {
  vi: {
    'paymentMethod.title': 'Phương thức thanh toán',
    'paymentMethod.intro': 'Kế toán chọn sổ cho từng phương thức. Phiếu thu dùng tài khoản mặc định của sổ.',
    'paymentMethod.method': 'Phương thức',
    'paymentMethod.journal': 'Sổ nhật ký',
    'paymentMethod.account': 'Tài khoản',
    'paymentMethod.status': 'Trạng thái',
    'paymentMethod.configured': 'Đã cấu hình',
    'paymentMethod.unconfigured': 'Chưa cấu hình',
    'paymentMethod.method.cash': 'Tiền mặt',
    'paymentMethod.method.transfer': 'Chuyển khoản',
    'paymentMethod.method.cod': 'COD',
    'paymentMethod.method.card': 'Thẻ',
    'paymentMethod.editTitle': 'Cấu hình: {method}',
    'paymentMethod.viewTitle': 'Phương thức: {method}',
    'paymentMethod.chooseJournal': 'Chọn sổ',
    'paymentMethod.journalHelp':
      'Sổ tiền mặt hoặc ngân hàng. Tài khoản là tài khoản mặc định của sổ; phiếu thu ghi nợ tài khoản này và có tài khoản phải thu của công ty.',
    'paymentMethod.save': 'Lưu',
    'paymentMethod.cancel': 'Huỷ',
    'paymentMethod.edit': 'Sửa',
    'paymentMethod.setup': 'Cấu hình',
    'paymentMethod.accountingOnly': 'Chỉ kế toán sửa',
    'paymentMethod.accountingOnlyHint':
      'Bạn chỉ xem được phương thức nào đã sẵn sàng. Sổ nhật ký và tài khoản không hiện với sale.',
    'paymentMethod.loadFailed': 'Không đọc được phương thức.',
    'paymentMethod.notFound': 'Phương thức không tồn tại hoặc bạn không có quyền xem.',
    'paymentMethod.empty': 'Chưa có phương thức',
    'paymentMethod.emptyHint': 'Không đọc được danh sách phương thức.',
  },
  en: {
    'paymentMethod.title': 'Payment methods',
    'paymentMethod.intro':
      'Accounting chooses the journal for each method. Receipts use the journal’s default account.',
    'paymentMethod.method': 'Method',
    'paymentMethod.journal': 'Journal',
    'paymentMethod.account': 'Account',
    'paymentMethod.status': 'Status',
    'paymentMethod.configured': 'Set up',
    'paymentMethod.unconfigured': 'Not set up',
    'paymentMethod.method.cash': 'Cash',
    'paymentMethod.method.transfer': 'Bank transfer',
    'paymentMethod.method.cod': 'COD',
    'paymentMethod.method.card': 'Card',
    'paymentMethod.editTitle': 'Set up: {method}',
    'paymentMethod.viewTitle': 'Method: {method}',
    'paymentMethod.chooseJournal': 'Choose a journal',
    'paymentMethod.journalHelp':
      "A cash or bank journal. The account is the journal's default account; a receipt debits it and credits the company's receivable account.",
    'paymentMethod.save': 'Save',
    'paymentMethod.cancel': 'Cancel',
    'paymentMethod.edit': 'Edit',
    'paymentMethod.setup': 'Set up',
    'paymentMethod.accountingOnly': 'Accounting only',
    'paymentMethod.accountingOnlyHint':
      'You can see which methods are ready. Journals and accounts are not shown to sellers.',
    'paymentMethod.loadFailed': 'The method could not be read.',
    'paymentMethod.notFound': 'The method does not exist or you may not view it.',
    'paymentMethod.empty': 'No methods',
    'paymentMethod.emptyHint': 'The list of methods could not be read.',
  },
}

export const paymentMethodRecordLabels = {
  vi: {
    'recordModal.loadFailed': 'Không đọc được phương thức.',
    'recordModal.notFound': 'Phương thức không tồn tại hoặc bạn không có quyền xem.',
    'recordModal.saved': 'Đã lưu phương thức.',
  },
  en: {
    'recordModal.loadFailed': 'The method could not be read.',
    'recordModal.notFound': 'The method is gone or you cannot view it.',
    'recordModal.saved': 'Method saved.',
  },
}
