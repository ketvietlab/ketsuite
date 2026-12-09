// The quotation and order page, client side: the entry of the `sale-order-modal.mjs` bundle
// (tools/build-backend-client.mjs). The definition names the record's context route, cards,
// dialogs and commands; the KetSuite record runtime renders it as a page. The views are in the
// sibling files: body.tsx composes the cards, aside.tsx the rail, actions.tsx the header,
// dialogs.tsx the nested steps and commands.ts what each submit sends.

import { Badge, Inline } from 'faifo-design'
import type { RecordDefinition } from '../../../../ui/client/record-runtime.tsx'
import { createRecordPage } from '../../../../ui/client/record-runtime.tsx'
import { createRecordPageRuntime } from '../../../../ui/client/record-page-runtime.ts'
import type { RecordPageIslandProps } from '../../../../ui/record-islands.tsx'
import { USER_RECORD_LABELS } from '../../../user/modal-labels.ts'
import { pageActions } from './actions.tsx'
import { aside } from './aside.tsx'
import { benefitDialogs } from './benefit-dialogs.tsx'
import { body } from './body.tsx'
import { paymentCommands } from '../order-payments/commands.ts'
import { label, paymentDialogs } from '../order-payments/dialogs.tsx'
import { paymentsTab } from '../order-payments/tab.tsx'
import { commands } from './commands.ts'
import { copyDialog } from './copy-dialog.tsx'
import { orderDialogs } from './dialogs.tsx'
import { discountDialog } from './discount-dialog.tsx'
import { pageLang, t } from './shared.tsx'
import { templateDialogs } from './template-dialogs.tsx'
import type { SaleOrderModalData } from './types.ts'
import { orderPageUrl } from './urls.ts'

export type { SaleOrderModalData } from './types.ts'

export const saleOrderModalDefinition: RecordDefinition<SaleOrderModalData> = {
  observeDrafts: ['lines', 'basis', 'method', 'value', 'sourceId'],
  kind: 'sale.order',
  // Wide even while new: the quotation's terms take the form's two columns instead of one long column.
  size: 'large',
  labels: () => USER_RECORD_LABELS[pageLang()],
  context: {
    route: (id, creating) => {
      const record = creating ? 'new' : encodeURIComponent(id)
      return `/admin/sales/record/${record}/context?lang=${pageLang()}`
    },
    query: ['company', 'branch'],
  },
  title: (c) => (c.creating ? t(c, 'action.create') : String(c.data.record.name)),
  status: (c) =>
    c.creating ? null : (
      <Inline
        items={[
          <Badge label={t(c, `state.${c.data.record.state}`)} />,
          ...(c.data.record.locked ? [<Badge label={t(c, 'order.locked')} tone="warning" />] : []),
        ]}
      />
    ),
  body,
  tabs: [
    {
      id: 'details',
      label: (c) => label(c, 'details'),
      visible: (c) => Boolean(c.data.orderPayments || c.data.orderPaymentsError),
      view: body,
    },
    {
      id: 'payments',
      label: (c) => label(c, 'title'),
      visible: (c) => Boolean(c.data.orderPayments || c.data.orderPaymentsError),
      view: paymentsTab,
    },
  ],
  pageActions,
  // The rail holds the order's delivery plan (P51), then its conversation and activities.
  pageAside: aside,
  pageAsideLabel: (c) => t(c, 'order.aside.label'),
  pageAsideWhenStacked: 'after',
  // The rail sits beside the order only where the lines still have room for their columns (D22).
  pageAsideBreakpoint: 'wide',
  dialogs: {
    copy: copyDialog,
    ...benefitDialogs,
    ...templateDialogs,
    discount: discountDialog,
    ...orderDialogs,
    ...paymentDialogs,
  },
  commands: { ...commands, ...paymentCommands },
}

// The page's view state and context live in a Store and a Mirror of its own, so no module-level
// variable holds an order. The create command declares its form schema (form.ts); the other
// commands send the whole input the server function reads, and the function checks it again.
export const saleOrderPageDefinition: RecordDefinition<SaleOrderModalData> = {
  ...saleOrderModalDefinition,
  cache: false,
  pageRuntime: () => createRecordPageRuntime({ kind: 'sale.order' }),
}

export const saleOrderPage = (props: RecordPageIslandProps) =>
  createRecordPage(saleOrderPageDefinition, { path: orderPageUrl })(props)
