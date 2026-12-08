import type { Translator } from '@ketvietlab/ketjs'
import type { JSXChild } from '@ketvietlab/ketjs-view'
import {
  CardGrid,
  emptyState,
  formatMoney,
  formatNumber,
  icon,
  Metric,
  Section,
  stack,
  Surface,
} from '../../../../ui/client/kit.ts'
import { percentText, periodLabel } from '../period/format.ts'
import { trendOf } from '../period/trend.tsx'
import { analysisChart } from './chart.tsx'
import { analysisControls } from './controls.tsx'
import { groupsTable } from './groups-table.tsx'
import { ANALYSIS_MEASURES } from './paths.ts'
import type { AnalysisAnswer } from './types.ts'

const n = (value: unknown): number => Number(value ?? 0)

/** The analysis once its answer is in: the choices, the totals against the period before, the chart and the groups. */
export function analysisBody(_: Translator, answer: AnalysisAnswer) {
  const { analysis: a, lang } = answer
  const money = (value: unknown) => formatMoney(_, value, a.currency)
  const measures = ANALYSIS_MEASURES.filter((measure) => measure !== 'margin' || a.margin)
  const measure = measures.includes(answer.measure) ? answer.measure : 'revenue'
  const total = a.totals.revenue
  const cards: Array<{ id: string; label: string; value: string; trend: JSXChild; detail?: string }> = [
    {
      id: 'revenue',
      label: _('sale_backend.report.revenue'),
      value: money(a.totals.revenue),
      trend: trendOf(_, a.totals.revenue, a.previousTotals.revenue),
    },
    {
      id: 'orders',
      label: _('sale_backend.report.orders'),
      value: formatNumber(lang, a.totals.orders),
      trend: trendOf(_, a.totals.orders, a.previousTotals.orders),
    },
    ...(a.margin
      ? [
          {
            id: 'margin',
            label: _('sale_backend.report.margin'),
            value: money(a.margin.margin),
            trend: trendOf(_, a.margin.margin, a.margin.previous),
            detail: [
              n(total)
                ? `${_('sale_backend.report.marginRate')}: ${percentText(_, n(a.margin.margin) / n(total))}`
                : '',
              a.margin.unknownLines
                ? _('sale_backend.report.unknownCost', { count: formatNumber(lang, a.margin.unknownLines) })
                : '',
            ]
              .filter(Boolean)
              .join(' · '),
          },
        ]
      : []),
  ]
  const chartLabel = _('sale_backend.report.chart', {
    measure: _(`sale_backend.report.${measure}`),
    group: _(`sale_backend.report.group.${a.groupBy}`).toLocaleLowerCase(lang),
  })
  const monthName = (key: string) => periodLabel(_, key)
  return stack(
    [
      analysisControls(_, answer, measures),
      <Section
        // The period is the first choice above; what the trends compare with is the news here.
        title={_('sale_backend.report.comparedWith', { period: periodLabel(_, a.previous) })}
        body={
          <CardGrid
            items={cards}
            id={(card) => card.id}
            card={(card) => (
              <Metric
                label={card.label}
                value={card.value}
                trend={card.trend}
                detail={card.detail || undefined}
                tone="money"
              />
            )}
          />
        }
      />,
      ...(a.groups.length
        ? [
            <Section
              title={chartLabel}
              body={<Surface body={analysisChart(_, lang, a, measure, chartLabel, monthName)} />}
            />,
            <Section
              title={_('sale_backend.report.groups')}
              body={<Surface padding="none" body={groupsTable(_, lang, a, monthName)} />}
            />,
          ]
        : [
            emptyState(_('sale_backend.report.empty'), _('sale_backend.report.emptyHint'), {
              icon: icon('shopping-bag'),
            }),
          ]),
    ],
    'loose',
  )
}
