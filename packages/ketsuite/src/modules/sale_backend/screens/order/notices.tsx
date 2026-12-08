// What the order warns about above its cards: the customer's credit, and the sale warnings
// of the lines (the `sale.warning-preview` island).

import { Notice } from 'faifo-design'
import { recordIsland } from '../../../../ui/client/record-runtime.tsx'
import { saleWarningSelection } from '../../record/warning-selection.ts'
import type { Context } from './shared.tsx'

export const warningNotices = (c: Context) =>
  c.data.saleWarningsOn && c.data.permissions.previewWarnings && c.data.record.state !== 'cancel'
    ? recordIsland('sale.warning-preview', {
        id: JSON.stringify(saleWarningSelection(c.data.record, c.recordDraft ?? c.draft)),
        title: '',
        loading: c.t('backend.relation.loading'),
      })
    : null

export const creditNotice = (c: Context) =>
  c.data.creditWarning ? (
    <Notice tone="warning" title={c.t('sale_backend.customers.overTitle')} message={c.data.creditWarning} />
  ) : null
