import type { Translator } from '@ketvietlab/ketjs'
import { ColumnChart } from 'faifo-design'
import { BarChart, formatMoney, formatNumber } from '../../../../ui/client/kit.ts'
import type { ChartBar } from '../../../../ui/client/kit.ts'
import { monthShort, monthsOf } from '../period/format.ts'
import type { AnalysisMeasure } from './paths.ts'
import type { AnalysisGroupRow, SalesAnalysis } from './types.ts'

const n = (value: unknown): number => Number(value ?? 0)

/** The measure of a group as a number, for the length of its bar or column. */
export const amountOf = (measure: AnalysisMeasure, group: AnalysisGroupRow) =>
  measure === 'orders' ? group.orders : n(measure === 'margin' ? group.margin : group.revenue)

/** The measure of a group as the reader reads it. */
export const shownAs = (
  _: Translator,
  lang: string,
  measure: AnalysisMeasure,
  currency: string,
  group: AnalysisGroupRow,
) =>
  measure === 'orders'
    ? _('sale_backend.report.count', { count: formatNumber(lang, group.orders) })
    : measure === 'margin' && group.margin == null
      ? '—'
      : formatMoney(_, measure === 'margin' ? group.margin : group.revenue, currency)

/**
 * A group's name: a month, the name it carries, or what a missing one is called. The month is
 * named only for a grouping by month: any other key is an id (`spa-customer`), not a period.
 */
export const groupLabel = (
  _: Translator,
  a: SalesAnalysis,
  group: AnalysisGroupRow,
  monthName: (key: string) => string,
) =>
  a.groupBy === 'month'
    ? monthName(group.key)
    : group.key
      ? group.label
      : _(`sale_backend.report.none.${a.groupBy}`)

/** The chart of the grouping: columns by month (the quiet months too), else a bar per group. */
export function analysisChart(
  _: Translator,
  lang: 'vi' | 'en',
  a: SalesAnalysis,
  measure: AnalysisMeasure,
  chartLabel: string,
  monthName: (key: string) => string,
) {
  const shown = (group: AnalysisGroupRow) => shownAs(_, lang, measure, a.currency, group)
  if (a.groupBy === 'month') {
    const byMonth = new Map(a.groups.map((group) => [group.key, group]))
    const blank = (key: string): AnalysisGroupRow => ({
      key,
      label: key,
      revenue: '0',
      orders: 0,
      margin: '0',
      href: '',
    })
    return (
      <ColumnChart
        label={chartLabel}
        points={monthsOf(a.period).map((key) => ({
          id: key,
          label: monthShort(_, key),
          value: Math.max(0, amountOf(measure, byMonth.get(key) ?? blank(key))),
        }))}
        value={(point) => shown(byMonth.get(point.id) ?? blank(point.id))}
        tick={(value) =>
          measure === 'orders'
            ? formatNumber(lang, value)
            : formatMoney(_, value, a.currency, { compact: true })
        }
        empty={_('sale_backend.report.empty')}
      />
    )
  }
  return (
    <BarChart
      label={chartLabel}
      bars={a.groups.map(
        (group): ChartBar => ({
          id: group.key || '-',
          label: groupLabel(_, a, group, monthName),
          value: Math.max(0, amountOf(measure, group)),
          href: group.href,
        }),
      )}
      value={(bar) => shown(a.groups.find((group) => (group.key || '-') === bar.id)!)}
      empty={_('sale_backend.report.empty')}
    />
  )
}
