// The page's header actions: Back, Help, loyalty, the documents it prints, then the order's
// next step (send, confirm, sync) and what changes it beyond that (reset, lock, cancel, copy).

import { ActionGroup, AppSwitcherHelp, Button, LinkButton } from 'faifo-design'
import { RecordCloseTrigger } from '../../../../ui/client/record-form.tsx'
import { HELP } from '../../../product_backend/screens/help-words.ts'
import { copyAction } from './copy-dialog.tsx'
import { action, locallyOwned, t } from './shared.tsx'
import type { Context } from './shared.tsx'

/** What changes the order beyond its next step — reset, lock, cancel — sits in the header beside it. */
const stateActions = (c: Context) => [
  ...(c.data.record.state === 'cancel' && c.data.permissions.resetOrder ? [action(c, 'reset', 'reset')] : []),
  ...(c.data.record.state === 'sale' && c.data.permissions.lockOrder
    ? [action(c, c.data.record.locked ? 'unlock' : 'lock', c.data.record.locked ? 'unlock' : 'lock')]
    : []),
  ...(c.data.record.state !== 'cancel' &&
  !c.data.record.locked &&
  !c.data.record.moves?.some((row) => row.state === 'done') &&
  c.data.permissions.cancelOrder
    ? [action(c, 'cancel', 'cancel')]
    : []),
]

const workflowActions = (c: Context) => [
  ...(c.data.record.state === 'draft' && c.data.permissions.sendQuotation ? [action(c, 'send', 'send')] : []),
  ...(['draft', 'sent'].includes(String(c.data.record.state)) && c.data.permissions.confirmOrder
    ? [action(c, 'confirm', 'confirm', true)]
    : []),
  ...(c.data.record.state === 'sale' && c.data.permissions.syncDeliveries ? [action(c, 'sync', 'sync')] : []),
  ...stateActions(c),
  copyAction(c),
]

/** The page's guide sits in the content slot (shell.tsx); its Help button is the way to it where the rail is hidden. */
export const pageActions = (c: Context) => (
  <ActionGroup
    actions={[
      <RecordCloseTrigger>
        <Button label={t(c, 'action.back')} variant="secondary" />
      </RecordCloseTrigger>,
      <AppSwitcherHelp label={HELP[c.data.lang].trigger} />,
      ...(c.data.loyalty ? [<LinkButton label={c.data.loyalty.label} href={c.data.loyalty.href} />] : []),
      ...(c.data.reports?.length
        ? [
            <ActionGroup
              label={t(c, 'order.print')}
              actions={c.data.reports.map((report) => <LinkButton label={report.label} href={report.href} />)}
            />,
          ]
        : []),
      ...(!c.creating && locallyOwned(c) ? workflowActions(c) : []),
    ]}
  />
)
