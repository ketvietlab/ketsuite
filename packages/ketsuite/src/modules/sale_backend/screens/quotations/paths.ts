/** Where the quotations list lives, the route its islands read through, and its island marker. */
export const QUOTATIONS_PATH = '/admin/sales/quotations'
export const QUOTATIONS_READ_PATH = '/admin/sales/quotations/read'
export const QUOTATIONS_MARKER = 'sale-quotation-list'
/** The states a quotation can be in, which is every state before the order is confirmed. */
export const QUOTATION_STATES = ['draft', 'sent', 'cancel'] as const
