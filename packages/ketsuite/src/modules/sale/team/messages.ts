import type { Message } from '@ketvietlab/ketjs'

// Messages of the team concern; the module's messages.ts spreads them into the catalogue.
export const teamMessages: Record<'vi' | 'en', Record<string, Message>> = {
  vi: {
    'error.team.required': 'Nhập tên đội.',
    'error.team.tooLong': 'Tên đội dài tối đa 60 ký tự.',
    'error.team.duplicateName': 'Đã có đội cùng tên trong công ty.',
    'error.team.leader': 'Chọn trưởng đội là người dùng đang hoạt động của công ty.',
    'error.team.member': 'Thành viên phải là người dùng đang hoạt động của công ty.',
    'error.team.tooMany': 'Mỗi đội có tối đa 100 thành viên.',
    'error.team.memberTaken': 'Có người đang ở một đội khác; mỗi người bán thuộc tối đa một đội đang dùng.',
    'error.team.target': 'Chỉ tiêu là số tiền nguyên, không âm, tối đa 15 chữ số.',
    'error.team.inactive': 'Đội đã lưu trữ; khôi phục rồi mới sửa.',
    'error.team.conflict': 'Đội vừa được người khác sửa; tải lại rồi thử lại.',
    'error.team.missing': 'Đội không tồn tại.',
    'error.team.orderMissing': 'Đơn không tồn tại.',
    'error.team.salesperson': 'Người bán phải là người dùng đang hoạt động của công ty.',
    'error.team.invalid': 'Chỉ chọn được đội đang dùng; đội đã lưu trữ chỉ giữ được trên đơn đang thuộc nó.',
  },
  en: {
    'error.team.required': 'Enter the team name.',
    'error.team.tooLong': 'A team name has at most 60 characters.',
    'error.team.duplicateName': 'The company already has a team with this name.',
    'error.team.leader': 'Choose an active user of the company to lead the team.',
    'error.team.member': 'Members must be active users of the company.',
    'error.team.tooMany': 'A team has at most 100 members.',
    'error.team.memberTaken':
      'Someone already sells in another team; a salesperson is in at most one team in use.',
    'error.team.target': 'The target is a whole, non-negative amount of at most 15 digits.',
    'error.team.inactive': 'The team is archived; restore it before editing.',
    'error.team.conflict': 'Someone else just changed this team; reload and try again.',
    'error.team.missing': 'The team does not exist.',
    'error.team.orderMissing': 'The order does not exist.',
    'error.team.salesperson': 'The salesperson must be an active user of the company.',
    'error.team.invalid':
      'Only a team in use can be chosen; an archived team stays only on the orders already in it.',
  },
}
