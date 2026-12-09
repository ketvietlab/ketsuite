// What one read of the order page shares: the request, the record, the viewer's permissions and
// the words and dates in the viewer's language. Server only.

import type { Route, Row, ServeContext } from '@ketvietlab/ketjs'
import { formatDateTime } from '../../../../ui/format.ts'
import { optionalRead } from '../../../backend/optional-read.ts'

export type OrderRead = {
  ctx: ServeContext
  url: URL
  req: Parameters<Route>[1]
  /** The order's id, or `new`. */
  orderId: string
  creating: boolean
  record: Row
  permissions: Record<string, boolean>
  lang: 'vi' | 'en'
  timezone: string
  translator: ReturnType<ServeContext['translate']>
  /** Reports and linked records keep the page's company and branch. */
  reportQuery: URLSearchParams
}

/** A public read that answers `fallback` where the function is not composed or not allowed. */
export const lookup = (
  read: Pick<OrderRead, 'ctx' | 'url' | 'req'>,
  fn: string,
  input: Record<string, unknown> = {},
) => optionalRead<Row[]>(read.ctx, fn, input, read.url, read.req, [])

export const dateTime = (read: OrderRead, value: unknown, style: Intl.DateTimeFormatOptions) =>
  Number.isNaN(Date.parse(String(value)))
    ? '—'
    : formatDateTime(read.lang, new Date(String(value)), { ...style, timeZone: read.timezone })
