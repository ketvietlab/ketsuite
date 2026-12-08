import { attributeMessages } from './attribute/messages.ts'
import { bulkMessages } from './bulk/messages.ts'
import { categoryMessages } from './category/messages.ts'
import { comboMessages } from './combo/messages.ts'
import { importMessages } from './import/messages.ts'
import { packagingMessages } from './packaging/messages.ts'
import { recordMessages } from './record/messages.ts'
import { tagMessages } from './tag/messages.ts'
import { templateMessages } from './template/messages.ts'
import { variantMessages } from './variant/messages.ts'
import type { Message } from '@ketvietlab/ketjs'

// Shared strings and the assembly of each concern's messages (kept beside its code).
export const messages: Record<string, Record<string, Message>> = {
  vi: {
    ...attributeMessages.vi,
    ...bulkMessages.vi,
    ...categoryMessages.vi,
    ...comboMessages.vi,
    ...importMessages.vi,
    ...packagingMessages.vi,
    ...recordMessages.vi,
    ...tagMessages.vi,
    ...templateMessages.vi,
    ...variantMessages.vi,
    'copy.suffix': 'bản sao',
    'app.title': 'Sản phẩm',
    'app.summary': 'Danh mục, mẫu sản phẩm và biến thể.',
    'app.category': 'Bán hàng',
    'type.goods': 'Hàng hoá',
    'type.service': 'Dịch vụ',
    'variant.count': { one: '{count} biến thể', other: '{count} biến thể' },
  },
  en: {
    ...attributeMessages.en,
    ...bulkMessages.en,
    ...categoryMessages.en,
    ...comboMessages.en,
    ...importMessages.en,
    ...packagingMessages.en,
    ...recordMessages.en,
    ...tagMessages.en,
    ...templateMessages.en,
    ...variantMessages.en,
    'copy.suffix': 'copy',
    'app.title': 'Products',
    'app.summary': 'Categories, product templates and variants.',
    'app.category': 'Sales',
    'type.goods': 'Goods',
    'type.service': 'Service',
    'variant.count': { one: '{count} variant', other: '{count} variants' },
  },
}
