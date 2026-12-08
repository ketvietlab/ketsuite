import type { Message } from '@ketvietlab/ketjs'

// Messages of the catalogue concern; the module's messages.ts spreads them into the catalogue.
export const catalogueMessages: Record<'vi' | 'en', Record<string, Message>> = {
  vi: {
    'error.catalogueFilters': 'Bộ lọc danh mục không hợp lệ. Hãy chọn lại bộ lọc.',
  },
  en: {
    'error.catalogueFilters': 'The catalogue filters are invalid. Choose the filters again.',
  },
}
