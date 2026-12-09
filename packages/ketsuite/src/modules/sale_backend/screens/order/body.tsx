// The order reads as one long page of titled cards, in the order it is worked on: its terms,
// its lines, then what was delivered and invoiced once there is any.

import { Stack } from 'faifo-design'
import { benefitSection } from './benefit-dialogs.tsx'
import { collectionCard } from './collection-card.tsx'
import { deliveryPlanCard } from './delivery-plan.tsx'
import { createCard, informationCard } from './information.tsx'
import { linesCard } from './lines.tsx'
import { creditNotice, warningNotices } from './notices.tsx'
import {
  canDeposit,
  canInvoice,
  costsCard,
  deliveriesCard,
  depositsCard,
  historyCard,
  invoicesCard,
} from './records.tsx'
import type { Context } from './shared.tsx'

const savedBody = (c: Context) => (
  <Stack
    items={[
      creditNotice(c),
      warningNotices(c),
      informationCard(c),
      // Where the order's delivery plan is still open, it is set beside its terms (P51).
      deliveryPlanCard(c),
      benefitSection(c),
      linesCard(c),
      ...(c.data.permissions.getLineCosts ? [costsCard(c)] : []),
      ...(c.data.record.moves?.length ? [deliveriesCard(c)] : []),
      ...(c.data.permissions.getCollectionWorkspace ? [collectionCard(c)] : []),
      ...(!c.data.orderPayments && (c.data.record.deposits?.length || canDeposit(c))
        ? [depositsCard(c)]
        : []),
      ...(c.data.record.invoices.length || canInvoice(c) ? [invoicesCard(c)] : []),
      ...(c.data.history ? [historyCard(c)] : []),
    ]}
  />
)

export const body = (c: Context) => (c.creating ? createCard(c) : savedBody(c))
