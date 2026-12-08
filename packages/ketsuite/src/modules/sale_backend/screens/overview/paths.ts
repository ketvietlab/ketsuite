// The addresses and names of the sales overview, in one place. Isomorphic.

export const OVERVIEW_PATH = '/admin/sales'

/** The read behind the overview: POST `{ href }`, answered `{ ok, value }`. */
export const OVERVIEW_READ_PATH = '/admin/sales/overview/read'
export const OVERVIEW_ISLAND = 'sale.overview'
/** The messages the island translates with: the server sends them with the answer. */
export const OVERVIEW_MESSAGE_PREFIXES = [
  'sale_backend.dashboard.',
  'sale_backend.report.',
  'sale_backend.field.',
  'sale_backend.invoiceStatus.',
  'sale_backend.order.',
  'sale_backend.orderList.',
  'sale_backend.menu.orders',
  'backend.table.',
] as const
