export const serviceCostingMessages = {
  vi: {
    'error.serviceCost.input': 'Dữ liệu giá thành không hợp lệ. Kiểm tra ngày, số tiền và tiêu thức.',
    'error.serviceCost.concurrent': 'Kỳ tính vừa thay đổi. Tải lại và thử lại.',
    'error.serviceCost.basis': 'Thiếu cơ sở phân bổ hợp lệ; số lượng không âm và hệ số phải lớn hơn 0.',
    'error.serviceCost.dates': 'Khoảng ngày hoặc ngày nghiệm thu không hợp lệ.',
    'error.serviceCost.accounts': 'Kiểm tra sổ nhật ký chung và các tài khoản đang hoạt động, không đối trừ.',
    'error.serviceCost.missing': 'Không tìm thấy kỳ tính hoặc đề xuất trong công ty này.',
    'error.serviceCost.drift': 'Chứng từ nguồn đã thay đổi. Hủy đề xuất và tính lại từ sổ.',
    'error.serviceCost.changed': 'Mã yêu cầu đã được dùng với dữ liệu khác.',
    'error.serviceCost.objectCode': 'Mã đối tượng tập hợp chi phí đã tồn tại.',
    'error.serviceCost.object': 'Đối tượng tập hợp chi phí thiếu, trùng hoặc ngoài danh sách.',
    'error.serviceCost.source': 'Chọn nguồn chi phí chưa được dùng; tổng chi phí phải lớn hơn 0.',
    'error.serviceCost.negative': 'Tổng chi phí của một đối tượng bị âm. Kiểm tra các khoản giảm chi phí.',
    'error.serviceCost.notApplied': 'Kết chuyển chi phí phải được ghi sổ trước khi nghiệm thu.',
    'error.serviceCost.pending': 'Hoàn tất hoặc hủy đề xuất nghiệm thu đang chờ trước khi tạo lần tiếp theo.',
    'error.serviceCost.percent':
      'Tỷ lệ nghiệm thu lũy kế phải từ 0–100%, không giảm phần đã ghi và phải có phần tăng.',
    'error.serviceCost.state': 'Trạng thái đề xuất không cho phép thao tác này.',
    'error.serviceCost.approver': 'Người duyệt phải đăng nhập và khác người lập đề xuất.',
    'error.serviceCost.dependents': 'Hủy hoặc đảo các lần nghiệm thu trước khi hủy hoặc đảo kết chuyển.',
    'error.serviceCost.sourceClaimed':
      'Dòng chứng từ đang được kỳ giá thành sử dụng. Hủy hoặc đảo kỳ liên quan trước.',
  },
  en: {
    'error.serviceCost.input': 'Invalid costing input. Check dates, amounts and allocation basis.',
    'error.serviceCost.concurrent': 'Costing changed concurrently. Reload and retry.',
    'error.serviceCost.basis':
      'A valid allocation basis is required; quantities must be non-negative and coefficients positive.',
    'error.serviceCost.dates': 'Invalid period or recognition date.',
    'error.serviceCost.accounts': 'Check the general journal and active, non-reconcilable accounts.',
    'error.serviceCost.missing': 'The run or proposal was not found in this company.',
    'error.serviceCost.drift':
      'Source evidence changed. Cancel the proposal and recalculate from the ledger.',
    'error.serviceCost.changed': 'The request id already belongs to different data.',
    'error.serviceCost.objectCode': 'The cost object code already exists.',
    'error.serviceCost.object': 'Cost objects are missing, duplicated or outside the selection.',
    'error.serviceCost.source': 'Select unused cost sources with a positive total cost.',
    'error.serviceCost.negative': 'An object has a negative total. Review cost reductions.',
    'error.serviceCost.notApplied': 'Post the allocation entry before recognizing costs.',
    'error.serviceCost.pending': 'Complete or cancel the pending recognition before creating another.',
    'error.serviceCost.percent':
      'Cumulative recognition must be 0–100%, not reduce posted amounts, and add a positive amount.',
    'error.serviceCost.state': 'The proposal state does not allow this action.',
    'error.serviceCost.approver': 'The approver must be signed in and different from the proposer.',
    'error.serviceCost.dependents':
      'Cancel or reverse recognitions before cancelling or reversing the allocation.',
    'error.serviceCost.sourceClaimed':
      'A costing run reserves this source. Cancel or reverse the related allocation first.',
  },
}
