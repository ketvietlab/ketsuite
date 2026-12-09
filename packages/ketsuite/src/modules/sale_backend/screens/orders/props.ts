import type { Translator } from '@ketvietlab/ketjs'
import type { SearchFilterConfig } from 'faifo-design'
import type { RowListProps } from '../../../../ui/client/row-list-island.tsx'
import { rowListLabels } from '../../../backend/row-list-islands.ts'
import { orderColumns } from './columns.ts'
import { ORDERS_MARKER, ORDERS_PATH } from './paths.ts'
import type { PrintReport } from './types.ts'

/** The orders islands' props: where they read, what they draw, and that a row opens its page. */
export const orderListProps = (
  _: Translator,
  options: {
    href: string
    read: string
    bar: SearchFilterConfig
    detailSuffix: string
    printReport: PrintReport
  },
): RowListProps => ({
  read: options.read,
  href: options.href,
  marker: ORDERS_MARKER,
  lang: _.locale === 'en' ? 'en' : 'vi',
  columns: orderColumns(_, options.printReport),
  labels: rowListLabels(_, {
    empty: _('sale_backend.orderList.empty'),
    emptyHint: _('sale_backend.orderList.emptyHint'),
    announce: _.locale === 'en' ? '{from}–{to} of {total} orders' : '{from}–{to} / {total} đơn',
    announceNone: _('sale_backend.orderList.empty'),
  }),
  controls: { kind: 'bar', config: options.bar },
  open: { kind: 'page', path: `${ORDERS_PATH}/{id}${options.detailSuffix}` },
  chooseColumns: true,
  pin: ['productId'],
})
