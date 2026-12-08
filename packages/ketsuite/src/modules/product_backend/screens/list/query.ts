import type { ListState } from '@ketvietlab/ketjs'
import { PRODUCT_LIST_PATH } from './paths.ts'

/**
 * The list's URL, on this list's path whatever the caller sent. A route modal over the
 * list and a one-off notice are not the list's state, so its links do not carry them.
 */
export const listUrl = (href: unknown): URL => {
  const url = new URL(typeof href === 'string' && href ? href : PRODUCT_LIST_PATH, 'http://ket.local')
  if (url.pathname !== PRODUCT_LIST_PATH) return new URL(PRODUCT_LIST_PATH, 'http://ket.local')
  for (const key of ['bulkError', 'record', 'bulkProduct']) url.searchParams.delete(key)
  url.hash = ''
  return url
}

export const cloneState = (state: ListState): ListState => structuredClone(state)

export const samePath = (left: unknown[], right: unknown[]): boolean =>
  left.length === right.length &&
  left.every((value, index) => JSON.stringify(value) === JSON.stringify(right[index]))

/** The way the catalogue is shown, kept in the URL: rows or cards. */
export const viewOf = (href: string): 'list' | 'kanban' =>
  new URL(href, 'http://ket.local').searchParams.get('view') === 'kanban' ? 'kanban' : 'list'

export const withView = (href: string, view: 'list' | 'kanban'): string => {
  const url = new URL(href, 'http://ket.local')
  if (view === 'list') url.searchParams.delete('view')
  else url.searchParams.set('view', view)
  return `${url.pathname}${url.search}`
}

export const pageNumberOf = (href: string): number => {
  const page = Number(new URL(href, 'http://ket.local').searchParams.get('page') ?? 1)
  return Number.isInteger(page) && page > 0 ? page : 1
}

/** The export of exactly what the list shows now: the same query on the export route. */
export const exportHref = (href: string): string => {
  const target = new URL(href, 'http://ket.local')
  target.pathname = `${PRODUCT_LIST_PATH}/export`
  return target.pathname + target.search
}
