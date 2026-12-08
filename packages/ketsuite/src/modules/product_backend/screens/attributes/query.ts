// The list's address, read and written: the URL is the only state of the list.
// `record`, `dialog` and `create` belong to the modal and never enter the list query.

import { ATTRIBUTE_DISPLAY_TYPES, ATTRIBUTE_VARIANT_POLICIES } from './form.ts'
import { ATTRIBUTE_PATH } from './paths.ts'
import type { AttributeQuery } from './types.ts'

/** The filter groups of the list: the URL key and the values it may carry (comma separated, OR within a group). */
export const ATTRIBUTE_FILTERS = [
  { key: 'displayType', values: ATTRIBUTE_DISPLAY_TYPES },
  { key: 'createVariant', values: ATTRIBUTE_VARIANT_POLICIES },
] as const

const KEPT = ['lang', 'company', 'branch', 'q', 'sort', 'dir']

/** The allowed values of one filter group named in `value`, in the group's order. */
export const attributeFilterValues = (
  key: (typeof ATTRIBUTE_FILTERS)[number]['key'],
  value: string | null,
) => {
  const asked = new Set((value ?? '').split(','))
  return ATTRIBUTE_FILTERS.find((group) => group.key === key)!.values.filter((item) => asked.has(item))
}

export function attributeQuery(url: URL, pageSize?: number): AttributeQuery {
  const clean = new URL(ATTRIBUTE_PATH, url)
  for (const key of KEPT) {
    const value = url.searchParams.get(key)
    if (value) clean.searchParams.set(key, value)
  }
  for (const group of ATTRIBUTE_FILTERS) {
    const selected = attributeFilterValues(group.key, url.searchParams.get(group.key))
    if (selected.length) clean.searchParams.set(group.key, selected.join(','))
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

export const attributeHref = (href: string, patch: Record<string, string | null>) => {
  const url = new URL(href, 'http://ket.local')
  for (const [key, value] of Object.entries(patch))
    value == null ? url.searchParams.delete(key) : url.searchParams.set(key, value)
  return attributeQuery(url).href
}
