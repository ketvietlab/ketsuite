import type { Translator } from '@ketvietlab/ketjs'
import type { SearchFilterConfig } from 'faifo-design'
import type { RowListProps } from '../../../../ui/client/row-list-island.tsx'
import { rowListLabels } from '../../../backend/row-list-islands.ts'
import { quotationColumns } from './columns.ts'
import { QUOTATIONS_MARKER, QUOTATIONS_PATH } from './paths.ts'
import type { PrintReport } from './types.ts'

/** The quotations islands' props: where they read, what they draw, and that a row opens its page. */
export const quotationListProps = (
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
  marker: QUOTATIONS_MARKER,
  lang: _.locale === 'en' ? 'en' : 'vi',
  columns: quotationColumns(_, options.printReport),
  labels: rowListLabels(_, {
    empty: _('sale_backend.quotation.empty'),
    emptyHint: _('sale_backend.quotation.emptyHint'),
    announce: _.locale === 'en' ? '{from}–{to} of {total} quotations' : '{from}–{to} / {total} báo giá',
    announceNone: _('sale_backend.quotation.empty'),
  }),
  controls: { kind: 'bar', config: options.bar },
  open: { kind: 'page', path: `${QUOTATIONS_PATH}/{id}${options.detailSuffix}` },
  chooseColumns: true,
})
