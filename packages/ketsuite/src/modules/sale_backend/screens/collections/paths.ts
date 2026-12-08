// The addresses and names of the collections screens, in one place. Isomorphic.

export const COLLECTION_PATH = '/admin/sales/collections'

/** The read behind the workspace: POST `{ href }`, answered `{ ok, value }`. */
export const COLLECTION_READ_PATH = `${COLLECTION_PATH}/read`
export const COLLECTION_ISLAND = 'sale.collections'

/** The messages the island translates with: the server sends them with the answer. */
export const COLLECTION_MESSAGE_PREFIXES = ['sale_backend.collection.', 'backend.table.'] as const

/** The query keys a link to an action carries over from the workspace address or from the row. */
export const COLLECTION_CARRIED = ['id', 'fundId', 'orderId', 'transactionId'] as const
