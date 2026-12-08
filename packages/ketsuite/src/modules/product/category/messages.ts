import type { Message } from '@ketvietlab/ketjs'

// Messages of the category concern; messages.ts spreads them into the module's catalogue.
export const categoryMessages: Record<'vi' | 'en', Record<string, Message>> = {
  vi: {
    'error.category.required': 'Vui lòng nhập tên nhóm.',
    'error.category.conflict': 'Nhóm hoặc tài khoản đã thay đổi. Tải lại trước khi lưu.',
    'error.category.nameLong': 'Tên nhóm tối đa 40 ký tự.',
    'error.category.nameSlash': 'Tên nhóm không được chứa dấu /.',
    'error.category.duplicateName': 'Đã có nhóm cùng tên trong nhóm cha này.',
    'error.category.parentInvalid': 'Chọn nhóm cha đang dùng, không phải chính nhóm này hoặc nhóm con.',
    'error.category.missing': 'Không tìm thấy nhóm sản phẩm.',
    'error.category.inactive': 'Khôi phục nhóm sản phẩm trước khi sử dụng.',
    'error.category.inUse': 'Nhóm còn sản phẩm, nhóm con hoặc quy tắc bảng giá đang dùng.',
    'error.category.parentInactive': 'Khôi phục nhóm cha trước khi khôi phục nhóm này.',
  },
  en: {
    'error.category.required': 'Enter a category name.',
    'error.category.conflict': 'The category or its accounts changed. Reload before saving.',
    'error.category.nameLong': 'Category names allow at most 40 characters.',
    'error.category.nameSlash': 'Category names cannot contain /.',
    'error.category.duplicateName': 'A category with this name already exists under this parent.',
    'error.category.parentInvalid': 'Choose an active parent outside this category and its descendants.',
    'error.category.missing': 'Category not found.',
    'error.category.inactive': 'Restore the category before using it.',
    'error.category.inUse': 'The category has active products, children or pricelist rules.',
    'error.category.parentInactive': 'Restore the parent before restoring this category.',
  },
}
