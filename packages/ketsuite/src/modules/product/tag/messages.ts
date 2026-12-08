import type { Message } from '@ketvietlab/ketjs'

// Messages of the tag concern; messages.ts spreads them into the module's catalogue.
export const tagMessages: Record<'vi' | 'en', Record<string, Message>> = {
  vi: {
    'error.tag.required': 'Vui lòng nhập tên thẻ.',
    'error.tag.tooLong': 'Tên thẻ tối đa 30 ký tự.',
    'error.tag.duplicateName': 'Đã có thẻ cùng tên, kể cả thẻ đã lưu trữ.',
    'error.tag.inactive': 'Khôi phục thẻ trước khi sửa.',
    'error.tag.missing': 'Không tìm thấy thẻ sản phẩm.',
    'error.tag.conflict': 'Thẻ đã thay đổi. Tải lại trước khi lưu.',
    'error.tag.invalid': 'Chọn thẻ đang dùng hoặc giữ thẻ đã gắn trên sản phẩm.',
    'error.tag.tooMany': 'Mỗi sản phẩm được gắn tối đa 20 thẻ.',
  },
  en: {
    'error.tag.required': 'Enter a tag name.',
    'error.tag.tooLong': 'Tag names allow at most 30 characters.',
    'error.tag.duplicateName': 'A tag already uses this name, including archived tags.',
    'error.tag.inactive': 'Restore the tag before editing.',
    'error.tag.missing': 'The product tag was not found.',
    'error.tag.conflict': 'The tag changed. Reload before saving.',
    'error.tag.invalid': 'Choose active tags or retain tags already attached to this product.',
    'error.tag.tooMany': 'A product can carry at most 20 tags.',
  },
}
