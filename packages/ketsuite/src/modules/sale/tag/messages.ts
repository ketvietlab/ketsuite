import type { Message } from '@ketvietlab/ketjs'

// Messages of the tag concern; the module's messages.ts spreads them into the catalogue.
export const tagMessages: Record<'vi' | 'en', Record<string, Message>> = {
  vi: {
    'error.tag.required': 'Nhập tên thẻ.',
    'error.tag.tooLong': 'Tên thẻ dài tối đa 30 ký tự.',
    'error.tag.duplicateName': 'Đã có thẻ cùng tên trong công ty.',
    'error.tag.inactive': 'Thẻ đã lưu trữ; khôi phục rồi mới sửa tên.',
    'error.tag.conflict': 'Thẻ vừa được người khác sửa; tải lại rồi thử lại.',
    'error.tag.missing': 'Thẻ không tồn tại.',
    'error.tag.orderMissing': 'Đơn không tồn tại.',
    'error.tag.invalid': 'Chỉ chọn được thẻ đang dùng; thẻ đã lưu trữ chỉ giữ được trên đơn đang mang nó.',
    'error.tag.tooMany': 'Mỗi đơn mang tối đa 10 thẻ.',
  },
  en: {
    'error.tag.required': 'Enter the tag name.',
    'error.tag.tooLong': 'A tag name has at most 30 characters.',
    'error.tag.duplicateName': 'The company already has a tag with this name.',
    'error.tag.inactive': 'The tag is archived; restore it before renaming.',
    'error.tag.conflict': 'Someone else just changed this tag; reload and try again.',
    'error.tag.missing': 'The tag does not exist.',
    'error.tag.orderMissing': 'The order does not exist.',
    'error.tag.invalid':
      'Choose active tags; an archived tag stays only on an order that already carries it.',
    'error.tag.tooMany': 'An order carries at most 10 tags.',
  },
}
