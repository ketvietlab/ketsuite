import { Badge, Text } from 'faifo-design'
import type { Wording } from './present.ts'
import type { ProductListRow } from './types.ts'

export const dash = () => Text({ children: '—', variant: 'bodyMd' })

/** As the product page words it: archived, kept but not sold, or on sale. */
export const statusBadge = (wording: Wording, row: ProductListRow) =>
  Badge({
    label: !row.active
      ? wording.labels['status.archived']
      : row.saleOk
        ? wording.labels['status.active']
        : wording.labels['status.notForSale'],
    tone: row.active && row.saleOk ? 'positive' : 'neutral',
    size: 'small',
  })
