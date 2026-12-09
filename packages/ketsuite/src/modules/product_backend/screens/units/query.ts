// The list's address, read and written: the URL is the only state of the list.
//
// `q`, `status`, `kind`, `page` and `pageSize` are the read's; `closed` (a folded family,
// repeated) belongs to the view and rides in the href only. `record`, `dialog` and `create`
// belong to the modal and never enter the query.

import { UNIT_PATH } from './paths.ts'
import type { UnitListQuery, UnitStatus } from './types.ts'
import type { UnitKind } from '../../units.ts'

const KEPT = ['lang', 'company', 'branch', 'q', 'status', 'kind']
const PAGE_SIZE = 50

export function unitQuery(url: URL, pageSize?: number): UnitListQuery {
  const clean = new URL(UNIT_PATH, url)
  for (const key of KEPT) {
    const value = url.searchParams.get(key)
    if (value) clean.searchParams.set(key, value)
  }
  const status = clean.searchParams.get('status')
  if (status !== 'archived' && status !== 'all') clean.searchParams.delete('status')
  const kind = clean.searchParams.get('kind')
  if (kind !== 'reference' && kind !== 'derived') clean.searchParams.delete('kind')
  for (const closed of url.searchParams.getAll('closed'))
    if (closed) clean.searchParams.append('closed', closed)
  const positive = (value: unknown, fallback: number) =>
    Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : fallback
  const page = positive(url.searchParams.get('page'), 1)
  const size = Math.min(100, positive(pageSize ?? url.searchParams.get('pageSize'), PAGE_SIZE))
  if (page > 1) clean.searchParams.set('page', String(page))
  if (size !== PAGE_SIZE) clean.searchParams.set('pageSize', String(size))
  return {
    href: `${clean.pathname}${clean.search}`,
    q: clean.searchParams.get('q') ?? '',
    status: (clean.searchParams.get('status') as UnitStatus | null) ?? 'active',
    kind: (clean.searchParams.get('kind') as UnitKind | null) ?? 'all',
    page,
    pageSize: size,
  }
}

/** The list's address with these parameters changed; `null` removes one. A new query starts on page 1. */
export const unitHref = (href: string, patch: Record<string, string | string[] | null>): string => {
  const url = new URL(href, 'http://ket.local')
  for (const [key, value] of Object.entries(patch)) {
    url.searchParams.delete(key)
    for (const one of value === null ? [] : Array.isArray(value) ? value : [value])
      if (one !== '') url.searchParams.append(key, one)
  }
  if (!('page' in patch)) url.searchParams.delete('page')
  return unitQuery(url).href
}
