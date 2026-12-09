import { SEARCH_PAGE_SIZE, SEARCH_PATH } from './paths.ts'
import type { SearchQuery } from './types.ts'

/** The list's URL as a query: only `q` and `page` stay, with the inherited `lang`, `company`, `branch`. */
export function searchQuery(url: URL): SearchQuery {
  const clean = new URL(SEARCH_PATH, url)
  for (const key of ['lang', 'company', 'branch']) {
    const value = url.searchParams.get(key)
    if (value) clean.searchParams.set(key, value)
  }
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100)
  if (q) clean.searchParams.set('q', q)
  const requested = Number(url.searchParams.get('page')),
    page = Number.isSafeInteger(requested) && requested > 0 ? requested : 1
  if (page > 1) clean.searchParams.set('page', String(page))
  return { href: clean.pathname + clean.search, q, page, pageSize: SEARCH_PAGE_SIZE }
}
export const searchHref = (href: string, patch: Record<string, string | null>) => {
  const url = new URL(href, 'http://ket.local')
  for (const [key, value] of Object.entries(patch))
    value == null ? url.searchParams.delete(key) : url.searchParams.set(key, value)
  return searchQuery(url).href
}
