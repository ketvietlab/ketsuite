import type { SaleGroup } from '../../group.ts'
import { invoiceRoute } from './routes.tsx'
import { invoiceWords } from './words.ts'

export const invoiceGroup: SaleGroup = {
  messages: invoiceWords,
  routes: { '/admin/sales/invoices/{id}': invoiceRoute },
}
