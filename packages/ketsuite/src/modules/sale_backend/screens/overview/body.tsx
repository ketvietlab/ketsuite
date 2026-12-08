import type { Translator } from '@ketvietlab/ketjs'
import { emptyState, icon, linkButton, Section, stack } from '../../../../ui/client/kit.ts'
import { counters } from './counters.tsx'
import { monthReport } from './month.tsx'
import { ordersTable } from './orders-table.tsx'
import type { OverviewAnswer } from './types.ts'

const joined = (path: string, query: string) => `${path}${path.includes('?') ? '&' : '?'}${query}`

/** The overview once its answer is in: counters, the month's report, the queue and the recent orders. */
export function overviewBody(_: Translator, answer: OverviewAnswer) {
  const { hrefs } = answer
  return stack(
    [
      counters(_, answer),
      ...(answer.month ? [monthReport(_, answer.lang, answer.month)] : []),
      <Section
        title={_('sale_backend.dashboard.awaiting')}
        actions={linkButton({
          label: _('sale_backend.dashboard.recent.all'),
          href: joined(hrefs.quotations, 'preset=sent'),
          variant: 'tertiary',
        })}
        body={ordersTable(_, answer.awaiting, emptyState(_('sale_backend.dashboard.queueEmpty'), ''))}
      />,
      <Section
        title={_('sale_backend.dashboard.recent.title')}
        description={_('sale_backend.dashboard.recent.hint')}
        actions={linkButton({
          label: _('sale_backend.dashboard.recent.all'),
          href: hrefs.orders,
          variant: 'tertiary',
        })}
        body={ordersTable(
          _,
          answer.recent,
          emptyState(_('sale_backend.orderList.empty'), _('sale_backend.orderList.emptyHint'), {
            icon: icon('shopping-bag'),
          }),
        )}
      />,
    ],
    'loose',
  )
}
