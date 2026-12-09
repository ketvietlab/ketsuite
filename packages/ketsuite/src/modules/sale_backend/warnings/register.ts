import type { SaleGroup } from '../group.ts'
import {
  customerWarningIsland,
  customerWarningRoute,
  warningPreviewIsland,
  warningPreviewRoute,
} from '../record/warning-routes.tsx'
import { warningWords } from './words.ts'

export const warningsGroup: SaleGroup = {
  islands: {
    'sale.customer-warning': customerWarningIsland,
    'sale.warning-preview': warningPreviewIsland,
  },
  routes: {
    '/admin/sales/customers/{id}/warning': customerWarningRoute,
    '/admin/sales/warnings/preview': warningPreviewRoute,
  },
  fills: {
    'partner_backend:record.salesProfile': `{% if may.sale.getPartnerWarning %}{% island "sale.customer-warning" %}{% endif %}`,
  },
  messages: warningWords,
}
