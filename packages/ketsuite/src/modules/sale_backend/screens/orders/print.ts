import type { Route, ServeContext } from '@ketvietlab/ketjs'
import type { PrintReport } from './types.ts'

/** The sales order document, when it is installed and published. */
export const orderPrintReport = async (
  ctx: ServeContext,
  url: URL,
  req: Parameters<Route>[1],
): Promise<PrintReport> =>
  (await ctx.reportsOf(url, req, 'sale.Order')).find((report) => report.id === 'sale.salesOrder')
