// What the customer page's files share: the context type, the page's language and its words.

import type { RecordContext } from '../../../../ui/client/record-runtime.tsx'
import type { CustomerPageData } from './types.ts'

export type CustomerContext = RecordContext<CustomerPageData>
export const pageLang = (): 'vi' | 'en' =>
  typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'vi'
export const customerText = (c: CustomerContext, key: string) => c.t('sale_backend.customers.' + key)
/** The id of the contact form, so the header's save button can submit it. */
export const CUSTOMER_FORM_ID = 'sale-customer-form'
