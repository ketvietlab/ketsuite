/** A quotation as `sale.listOrders` returns it, with its customer's name added. */
export type QuotationRow = Record<string, unknown>

/** The report a quotation prints through, when it is installed and published. */
export type PrintReport = { id: string; title: string } | undefined
