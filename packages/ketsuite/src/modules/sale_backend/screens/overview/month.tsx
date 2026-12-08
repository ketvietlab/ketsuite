import type { Translator } from '@ketvietlab/ketjs'
import {
  BarChart,
  CardGrid,
  dataTable,
  emptyState,
  formatDateTime,
  formatMoney,
  formatNumber,
  icon,
  linkButton,
  Metric,
  Progress,
  Section,
  stack,
  Surface,
  Tabs,
} from '../../../../ui/client/kit.ts'
import type { ChartBar, Tab } from '../../../../ui/client/kit.ts'
import { periodLabel } from '../period/format.ts'
import { trendOf } from '../period/trend.tsx'
import type { OverviewMonth } from './types.ts'

const n = (value: unknown): number => Number(value ?? 0)

/**
 * The month part of the sales overview (D18): its figures against the month before, the teams
 * against their targets, who sold what and the quotations about to lapse. Every figure opens the
 * orders it counts.
 */
export function monthReport(_: Translator, lang: 'vi' | 'en', month: OverviewMonth) {
  const r = month.report
  const count = (value: number) => formatNumber(lang, value)
  const money = (value: unknown) => formatMoney(_, value, r.currency)
  const tabs: Tab[] = month.months.map(({ period, href }) => ({
    id: period,
    label: periodLabel(_, period),
    href,
    active: period === r.period,
  }))
  const cards = [
    {
      id: 'revenue',
      label: _('sale_backend.report.revenue'),
      value: money(r.revenue),
      trend: trendOf(_, r.revenue, r.previousRevenue),
      detail: _('sale_backend.report.count', { count: count(r.orders) }),
      href: month.revenueHref,
    },
    {
      id: 'invoiced',
      label: _('sale_backend.report.invoiced'),
      value: money(r.invoiced),
      trend: trendOf(_, r.invoiced, r.previousInvoiced),
      detail: undefined,
      href: undefined,
    },
    ...(month.margin
      ? [
          {
            id: 'margin',
            label: _('sale_backend.report.margin'),
            value: money(month.margin.margin),
            trend: trendOf(_, month.margin.margin, month.margin.previous),
            detail: month.margin.unknownLines
              ? _('sale_backend.report.unknownCost', { count: count(month.margin.unknownLines) })
              : undefined,
            href: month.analysisHref,
          },
        ]
      : []),
  ]
  const bars: ChartBar[] = r.salespeople.map((row) => ({
    id: row.id,
    label: row.name,
    value: n(row.revenue),
    href: row.href,
  }))
  const reached = (team: (typeof r.teams)[number]) =>
    n(team.target) > 0 ? (n(team.invoiced) / n(team.target)) * 100 : null
  return stack(
    [
      <Section
        title={periodLabel(_, r.period)}
        actions={linkButton({
          label: _('sale_backend.report.openAnalysis'),
          href: month.analysisHref,
          variant: 'tertiary',
        })}
        body={stack([
          <Tabs label={_('sale_backend.report.period')} items={tabs} wrap />,
          <CardGrid
            items={cards}
            id={(card) => card.id}
            card={(card) => (
              <Metric
                label={card.label}
                value={card.value}
                trend={card.trend}
                detail={card.detail}
                href={card.href}
                tone="money"
              />
            )}
          />,
        ])}
      />,
      // Stacked rather than side by side: the target table needs its four columns.
      <Section
        title={_('sale_backend.report.teams')}
        body={
          <Surface
            padding="none"
            body={
              r.teams.length
                ? dataTable(_, {
                    responsive: 'stack',
                    rows: r.teams,
                    id: (row) => row.id,
                    rowHref: (row) => row.href,
                    columns: [
                      {
                        key: 'name',
                        label: _('sale_backend.report.team'),
                        priority: 'primary',
                        cell: (row) => row.name,
                      },
                      {
                        key: 'target',
                        label: _('sale_backend.report.target'),
                        align: 'end',
                        kind: 'currency',
                        cell: (row) =>
                          n(row.target) > 0 ? money(row.target) : _('sale_backend.report.noTarget'),
                      },
                      {
                        key: 'invoiced',
                        label: _('sale_backend.report.invoiced'),
                        align: 'end',
                        kind: 'currency',
                        cell: (row) => money(row.invoiced),
                      },
                      {
                        key: 'reached',
                        label: _('sale_backend.report.reached'),
                        cell: (row) => (
                          <Progress
                            value={reached(row)}
                            label={`${row.name}: ${_('sale_backend.report.reached')}`}
                          />
                        ),
                      },
                    ],
                  })
                : emptyState(_('sale_backend.report.noTeams'), _('sale_backend.report.noTeamsHint'), {
                    icon: icon('users'),
                  })
            }
          />
        }
      />,
      <Section
        title={_('sale_backend.report.bySalesperson')}
        body={
          <Surface
            body={
              <BarChart
                label={_('sale_backend.report.bySalesperson')}
                bars={bars}
                value={(bar) => money(r.salespeople.find((row) => row.id === bar.id)?.revenue ?? bar.value)}
                empty={_('sale_backend.report.noSales')}
              />
            }
          />
        }
      />,
      <Section
        title={_('sale_backend.report.todo')}
        body={
          <Surface
            padding="none"
            body={
              r.expiring.length
                ? dataTable(_, {
                    responsive: 'stack',
                    rows: r.expiring,
                    id: (row) => row.id,
                    rowHref: (row) => row.href,
                    columns: [
                      {
                        key: 'name',
                        label: _('sale_backend.field.name'),
                        priority: 'primary',
                        cell: (row) => row.name,
                      },
                      {
                        key: 'partner',
                        label: _('sale_backend.field.customer'),
                        cell: (row) => row.partnerName,
                      },
                      {
                        key: 'validity',
                        label: _('sale_backend.field.validityDate'),
                        cell: (row) =>
                          _(row.expired ? 'sale_backend.report.expired' : 'sale_backend.report.expires', {
                            date: formatDateTime(lang, Date.parse(String(row.validityDate)), {
                              dateStyle: 'short',
                            }),
                          }),
                      },
                      {
                        key: 'amount',
                        label: _('sale_backend.field.amountUntaxed'),
                        align: 'end',
                        kind: 'currency',
                        cell: (row) => money(row.amount),
                      },
                    ],
                  })
                : emptyState(_('sale_backend.report.todoEmpty'), '', { icon: icon('calendar') })
            }
          />
        }
      />,
    ],
    'loose',
  )
}
