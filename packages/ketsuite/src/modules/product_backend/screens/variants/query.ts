// The list's address, read and written: the URL is the only state of the list.
// Isomorphic: the server renders the loading page from it, the islands follow it, the export reads it.

import { VARIANT_LIST_PATH } from './paths.ts'
import type { VariantListQuery } from './types.ts'

const DEFAULT_PAGE_SIZE = 50
const origin = 'https://variants.invalid'

/** The keys the list owns in the URL; anything else (`lang`, `company`, `branch`) is carried over. */
export const VARIANT_QUERY_KEYS = ['use', 'q', 'type', 'category', 'tag', 'status', 'sort', 'dir'] as const

const pick = <T extends string>(value: string | null, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback

/** The read's input, from the list's URL. The read applies its own defaults again. */
export const variantQuery = (url: URL, pageSize = DEFAULT_PAGE_SIZE): VariantListQuery => ({
  q: url.searchParams.get('q') ?? '',
  use: pick(url.searchParams.get('use'), ['all', 'sale', 'purchase', 'notSold', 'tracked'] as const, 'all'),
  type: pick(url.searchParams.get('type'), ['all', 'goods', 'service', 'combo'] as const, 'all'),
  tagId: url.searchParams.get('tag') || null,
  categoryId: url.searchParams.get('category') || null,
  status: pick(url.searchParams.get('status'), ['active', 'archived', 'all'] as const, 'active'),
  sort: pick(url.searchParams.get('sort'), ['code', 'name'] as const, 'name'),
  dir: pick(url.searchParams.get('dir'), ['asc', 'desc'] as const, 'asc'),
  page: Math.max(Math.trunc(Number(url.searchParams.get('page'))) || 1, 1),
  pageSize,
})

/** The list's URL with these parameters changed; `null` removes one. A new query starts on page 1. */
export const variantHref = (href: string, changes: Record<string, string | null>): string => {
  const url = new URL(href, origin)
  for (const [key, value] of Object.entries(changes)) {
    url.searchParams.delete(key)
    if (value !== null && value !== '') url.searchParams.set(key, value)
  }
  if (!('page' in changes)) url.searchParams.delete('page')
  return `${url.pathname}${url.search}`
}

/** A query written back onto the list's base address; defaults leave no parameter behind. */
export const variantQueryHref = (base: string, query: VariantListQuery): string =>
  variantHref(base, {
    q: query.q || null,
    use: !query.use || query.use === 'all' ? null : query.use,
    type: query.type === 'all' ? null : query.type,
    tag: query.tagId ?? null,
    category: query.categoryId ?? null,
    status: query.status === 'active' ? null : query.status,
    sort: query.sort === 'name' ? null : query.sort,
    dir: query.dir === 'asc' ? null : query.dir,
    page: query.page > 1 ? String(query.page) : null,
  })

export const isListAddress = (url: URL): boolean =>
  url.pathname === VARIANT_LIST_PATH && !url.searchParams.has('record')
