import type { Translator } from '@ketvietlab/ketjs'
import { CardGrid, formatMoney, formatNumber, Metric } from '../../../../ui/client/kit.ts'
import type { OverviewAnswer } from './types.ts'

const joined = (path: string, query: string) => `${path}${path.includes('?') ? '&' : '?'}${query}`

/** The four counters; each is a link to the list it counts, already filtered. */
export function counters(_: Translator, answer: OverviewAnswer) {
  const { counts, hrefs, lang } = answer
  // A caption under a figure, so the exact đồng is neither readable nor the point. The full amount
  // is one click away, on the record it belongs to.
  const money = (value: unknown) => formatMoney(_, value, counts.currency, { compact: true })
  const cards = [
    {
      id: 'draft',
      label: _('sale_backend.dashboard.draft'),
      value: counts.draft,
      detail: _('sale_backend.dashboard.draftToday', { count: formatNumber(lang, counts.draftToday) }),
      href: joined(hrefs.quotations, 'preset=draft'),
      tone: 'neutral' as const,
    },
    {
      id: 'sent',
      label: _('sale_backend.dashboard.sent'),
      value: counts.sent,
      detail: _('sale_backend.dashboard.sentValue', { amount: money(counts.sentTotal) }),
      href: joined(hrefs.quotations, 'preset=sent'),
      tone: 'info' as const,
    },
    {
      id: 'sale',
      label: _('sale_backend.menu.orders'),
      value: counts.sale,
      detail: _('sale_backend.dashboard.saleValue', { amount: money(counts.saleTotal) }),
      href: hrefs.orders,
      tone: 'positive' as const,
    },
    {
      id: 'to-invoice',
      label: _('sale_backend.dashboard.toInvoice'),
      value: counts.toInvoice,
      detail: _('sale_backend.dashboard.toInvoiceValue', { amount: money(counts.toInvoiceTotal) }),
      // The orders waiting for an invoice, not every order (D19).
      href: joined(hrefs.orders, `preset=${encodeURIComponent('to invoice')}`),
      tone: 'warning' as const,
    },
  ]
  return (
    <CardGrid
      items={cards}
      id={(card) => card.id}
      card={(card) => (
        <Metric
          label={card.label}
          value={formatNumber(lang, card.value)}
          detail={card.detail}
          tone={card.tone}
          href={card.href}
        />
      )}
    />
  )
}
