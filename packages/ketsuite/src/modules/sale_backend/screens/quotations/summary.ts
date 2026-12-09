import type { Translator } from '@ketvietlab/ketjs'
import { formatNumber } from '../../../../ui/index.ts'
import type { QuotationRow } from './types.ts'

/** The line under the table: how many quotations the query shows, and in which state. */
export const quotationSummary = (_: Translator, rows: readonly QuotationRow[]): string => {
  const count = (state: string) => rows.filter((row) => row.state === state).length
  const n = (value: number) => formatNumber(_.locale, value)
  return [
    `${_('sale_backend.quotation.summary.total')}: ${n(rows.length)}`,
    `${_('sale_backend.quotation.summary.draft')}: ${n(count('draft'))}`,
    `${_('sale_backend.quotation.summary.sent')}: ${n(count('sent'))}`,
    `${_('sale_backend.quotation.summary.cancelled')}: ${n(count('cancel'))}`,
  ].join(' · ')
}
