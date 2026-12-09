import type { AnyRow } from '../../../backend/screen.ts'
import { localeQuery } from '../../../backend/screen.ts'

export const quotationListQuery = (url: URL): string => {
  const query = new URLSearchParams(url.searchParams)
  query.delete('invalid')
  const value = query.toString()
  return value ? `?${value}` : ''
}
export const quotationListPath = (url: URL): string => `/admin/sales/quotations${quotationListQuery(url)}`
export const quotationCreatePath = (url: URL): string =>
  `/admin/sales/quotations/new${quotationListQuery(url)}`
export const orderPath = (order: AnyRow, url: URL) =>
  `${['draft', 'sent', 'cancel'].includes(String(order.state)) ? '/admin/sales/quotations' : '/admin/sales/orders'}/${String(order.id)}${localeQuery(url)}`
/** An order's page, opened from a list that its Back returns to. */
export const orderPageHref = (url: URL, order: AnyRow | null): string => {
  const target = new URL(
    order ? orderPath(order, url) : `/admin/sales/quotations/new${localeQuery(url)}`,
    url,
  )
  target.searchParams.set('returnTo', `${url.pathname}${url.search}`)
  return `${target.pathname}${target.search}`
}
