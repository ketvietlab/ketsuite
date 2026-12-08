/** A confirmed sales order as `sale.listOrders` returns it. */
export type SalesOrderRow = Record<string, unknown>

/** The report an order prints through, when it is installed and published. */
export type PrintReport = { id: string; title: string } | undefined
