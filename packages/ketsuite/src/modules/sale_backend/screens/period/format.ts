// How a period, a month and a share read. Client-safe: the overview and the analysis draw them in the browser.

import type { Translator } from '@ketvietlab/ketjs'
import { formatDateTime } from '../../../../ui/client/kit.ts'

/** A period's name: "Tháng 10 năm 2026", "Quý 4 năm 2026", "Năm 2026". */
export function periodLabel(_: Translator, key: string): string {
  const [year, part] = key.split('-')
  if (!part) return _('sale_backend.report.yearLabel', { year: year! })
  if (part.startsWith('Q'))
    return _('sale_backend.report.quarterLabel', { year: year!, quarter: part.slice(1) })
  const monthName = formatDateTime('en', Date.UTC(Number(year), Number(part) - 1, 1), {
    month: 'long',
    timeZone: 'UTC',
  })
  return _('sale_backend.report.monthLabel', { year: year!, month: String(Number(part)), monthName })
}

/** A month under a column: "T10", "Oct". */
export function monthShort(_: Translator, key: string): string {
  const [year, month] = key.split('-')
  const monthName = formatDateTime('en', Date.UTC(Number(year), Number(month) - 1, 1), {
    month: 'short',
    timeZone: 'UTC',
  })
  return _('sale_backend.report.monthShort', { month: String(Number(month)), monthName })
}

/** A share or change as the reader writes it, one decimal: 32,3% in Vietnamese, 32.3% in English. */
export const percentText = (_: Pick<Translator, 'locale'>, ratio: number, signed = false) =>
  new Intl.NumberFormat(['en', 'qps'].includes(_.locale) ? 'en-US' : 'vi-VN', {
    style: 'percent',
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
    ...(signed ? { signDisplay: 'exceptZero' as const } : {}),
  }).format(ratio)

/** The months of a period, so a chart of a year shows its quiet months too. */
export function monthsOf(period: string): string[] {
  const [year, part] = period.split('-')
  const first = !part ? 1 : part.startsWith('Q') ? (Number(part.slice(1)) - 1) * 3 + 1 : Number(part)
  const count = !part ? 12 : part.startsWith('Q') ? 3 : 1
  return Array.from({ length: count }, (_, i) => `${year}-${String(first + i).padStart(2, '0')}`)
}
