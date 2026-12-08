// The links of the collections workspace. Isomorphic: the server builds the header's, the island the rest.

import { COLLECTION_CARRIED, COLLECTION_PATH } from './paths.ts'
import type { CollectionAction } from './forms.ts'
import type { CollectionLinks } from './types.ts'

const str = (value: unknown) => String(value ?? '')

/** A path that keeps the reader's language, whether or not it already has a query. */
export function localePath(lang: string | null, path: string): string {
  const target = new URL(path, 'http://ket.local')
  if (lang) target.searchParams.set('lang', lang)
  return `${target.pathname}${target.search}`
}

/** The page of one action: the row's own ids first, then the ones the workspace address has. */
export function actionHref(
  links: Pick<CollectionLinks, 'lang' | 'inherited'>,
  action: CollectionAction,
  row: Record<string, unknown> = {},
): string {
  const target = new URL(`${COLLECTION_PATH}/${action}`, 'http://ket.local')
  for (const key of COLLECTION_CARRIED) {
    const value = row[key] || links.inherited[key]
    if (value) target.searchParams.set(key, str(value))
  }
  return localePath(links.lang, `${target.pathname}${target.search}`)
}

/** The proof page of one collection. */
export const proofHref = (lang: string | null, id: unknown) =>
  localePath(lang, `${COLLECTION_PATH}/${encodeURIComponent(str(id))}/proof`)

/** The sales order a collection belongs to. */
export const orderHref = (lang: string | null, id: unknown) =>
  localePath(lang, `/admin/sales/orders/${encodeURIComponent(str(id))}`)
