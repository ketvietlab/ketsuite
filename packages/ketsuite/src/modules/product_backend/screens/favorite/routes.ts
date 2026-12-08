import { text } from '@ketvietlab/ketjs'
import type { Route, RouteEntry, ServeContext } from '@ketvietlab/ketjs'
import { seeOther } from '../../../backend/forms.ts'
import { recordModalCreateHref } from '../../../../ui/record-islands.tsx'
import { PRODUCT_LIST_PATH } from '../list/paths.ts'

/** The old "save this search" page: it now opens the saved-filter record modal over the list. */
export const FAVORITE_LEGACY_PATH = '/admin/product/templates/favorites/new'

export const favoriteRoutes: Record<string, RouteEntry> = {
  [FAVORITE_LEGACY_PATH]:
    (_ctx: ServeContext): Route =>
    async (url, req) => {
      if (req.method !== 'GET') return text('GET', { status: 405 })
      const source = new URL(url.searchParams.get('returnTo') ?? PRODUCT_LIST_PATH, 'http://ket.local')
      // Only the catalogue's own list can be returned to.
      const list =
        source.pathname === PRODUCT_LIST_PATH ? source : new URL(PRODUCT_LIST_PATH, 'http://ket.local')
      for (const key of ['modal', 'favoriteError', 'record', 'tab']) list.searchParams.delete(key)
      if (!list.searchParams.has('lang') && url.searchParams.has('lang'))
        list.searchParams.set('lang', url.searchParams.get('lang')!)
      return seeOther(recordModalCreateHref(list, { kind: 'product.savedFilter' }))
    },
}
