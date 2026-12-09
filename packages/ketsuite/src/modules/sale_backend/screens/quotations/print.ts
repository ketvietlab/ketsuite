import type { Route, ServeContext } from '@ketvietlab/ketjs'
import { localeQuery } from '../../../backend/screen.ts'
import type { PrintReport } from './types.ts'

/** The `?lang=` suffix the record and report links carry, from the list's URL. */
export const localeSuffix = (url: URL): string => localeQuery(url)

/** The printable document of a sales order kind, when it is installed and published. */
export const printReportOf = async (
  ctx: ServeContext,
  url: URL,
  req: Parameters<Route>[1],
  reportId: 'sale.quotation' | 'sale.salesOrder',
): Promise<PrintReport> =>
  (await ctx.reportsOf(url, req, 'sale.Order')).find((report) => report.id === reportId)
