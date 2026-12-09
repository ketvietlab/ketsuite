// The list's address, read and written: the URL is the only state of the list.

import { CATEGORY_PATH } from './paths.ts'
import type { CategoryQuery } from './types.ts'

const KEPT = ['lang', 'company', 'branch', 'q', 'status', 'sort', 'dir']

export function categoryQuery(url: URL, pageSize?: number): CategoryQuery {
  const clean = new URL(CATEGORY_PATH, url)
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

export const categoryHref = (href: string, patch: Record<string, string | null>) => {
  const url = new URL(href, 'http://ket.local')
  for (const [key, value] of Object.entries(patch))
    value == null ? url.searchParams.delete(key) : url.searchParams.set(key, value)
  return categoryQuery(url).href
}
