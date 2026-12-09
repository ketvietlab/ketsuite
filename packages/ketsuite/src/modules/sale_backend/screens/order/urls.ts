// The addresses the order page builds in the browser from the current location: the page's own
// path, the catalogue and a production order that returns here. Client only.

import { salesSectionPath } from './paths.ts'

const BASE = 'https://record.invalid'
const here = (): URL => new URL(typeof location === 'undefined' ? BASE : location.href)

/**
 * A quotation or order is a page of its own, not a modal over its list: the lines grid
 * needs the width, and the order is worked on, not glanced at. It stays at the address it
 * opened on; `new` becomes the quotation's id once created.
 */
export const orderPageUrl = (id: string): string =>
  `${id !== 'new' && location.pathname.startsWith('/admin/sales/orders/') ? '/admin/sales/orders' : '/admin/sales/quotations'}/${encodeURIComponent(id)}`

/** The catalogue of one order, keeping only the page's language, company and branch. */
export const catalogueHref = (id: string): string => {
  const url = here()
  url.pathname = `/admin/sales/catalogue/${encodeURIComponent(id)}`
  for (const key of [...url.searchParams.keys()])
    if (!['lang', 'company', 'branch'].includes(key)) url.searchParams.delete(key)
  return url.pathname + url.search
}

/**
 * The order's address in a list: its Back still returns to the list it came from, unless that
 * list no longer holds it.
 */
export const sectionHref = (section: 'quotations' | 'orders', id: string): string => {
  const url = new URL(location.href)
  url.pathname = `${salesSectionPath(section)}/${encodeURIComponent(id)}`
  const back = url.searchParams.get('returnTo')
  if (
    back &&
    !back.startsWith('/admin/sales?') &&
    back !== '/admin/sales' &&
    !back.startsWith(salesSectionPath(section))
  )
    url.searchParams.delete('returnTo')
  return `${url.pathname}${url.search}`
}

/** The order's page as it is now, so the production order's Back comes to this order. */
export const productionHref = (href: string): string => {
  if (typeof location === 'undefined') return href
  const url = new URL(href, location.href)
  url.searchParams.set('returnTo', `${location.pathname}${location.search}`)
  return `${url.pathname}${url.search}${url.hash}`
}
