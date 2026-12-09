// The list's address, read and written: the URL is the only state of the list.
//
// `q`, `status`, `sort`, `dir`, `page` and `pageSize` are the read's; `record`, `dialog` and
// `create` belong to the modal and never enter the query.

import { TEAM_PATH } from './paths.ts'
import type { TeamQuery } from './types.ts'

const KEPT = ['lang', 'company', 'branch', 'q', 'status', 'sort', 'dir']

export function teamQuery(url: URL, pageSize?: number): TeamQuery {
  const clean = new URL(TEAM_PATH, url)
  for (const key of KEPT) {
    const value = url.searchParams.get(key)
    if (value) clean.searchParams.set(key, value)
  }
  const positive = (value: unknown, fallback: number) =>
    Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : fallback
  const page = positive(url.searchParams.get('page'), 1)
  const size = Math.min(100, positive(pageSize ?? url.searchParams.get('pageSize'), 50))
  if (page > 1) clean.searchParams.set('page', String(page))
  if (size !== 50) clean.searchParams.set('pageSize', String(size))
  return {
    href: `${clean.pathname}${clean.search}`,
    q: clean.searchParams.get('q') ?? '',
    page,
    pageSize: size,
  }
}

/** The list's address with these parameters changed; `null` removes one. */
export const teamHref = (href: string, patch: Record<string, string | null>) => {
  const url = new URL(href, 'http://ket.local')
  for (const [key, value] of Object.entries(patch))
    value == null ? url.searchParams.delete(key) : url.searchParams.set(key, value)
  return teamQuery(url).href
}
