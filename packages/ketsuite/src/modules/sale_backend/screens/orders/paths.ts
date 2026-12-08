/** Where the sales orders list lives, the route its islands read through, and its island marker. */
export const ORDERS_PATH = '/admin/sales/orders'
export const ORDERS_READ_PATH = '/admin/sales/orders/read'
export const ORDERS_MARKER = 'sale-order-list'
/** The invoice states an order shows, and the two lock states. */
export const INVOICE_STATUSES = ['no', 'to invoice', 'upselling', 'invoiced'] as const
