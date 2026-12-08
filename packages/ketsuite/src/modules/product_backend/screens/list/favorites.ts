import { encodeListState, validateListState } from '@ketvietlab/ketjs'
import type { Ctx, ListSearchSpec, ListState, Row } from '@ketvietlab/ketjs'
import { savedFilters } from './filters/read.ts'
import { productFilterState } from './filters/state.ts'
import { PRODUCT_LIST_PATH } from './paths.ts'
import type { ProductListFavorite } from './types.ts'

/** The reader's saved searches as this list would apply them, each with its own link. */
export const favoritesOf = async (
  ctx: Ctx,
  spec: ListSearchSpec,
  state: ListState,
): Promise<ProductListFavorite[]> => {
  const canonical = (raw: Row) => {
    const value = { ...state, ...raw, sort: raw.sort ?? spec.defaultSort ?? [] } as ListState
    validateListState(spec, value)
    return productFilterState(value)
  }
  return savedFilters(ctx, spec.key, productFilterState(state), canonical, (row) => {
    const value = {
      ...state,
      ...canonical(row.state as Row),
      page: 1,
      openGroups: [],
      groupPages: {},
      favoriteId: String(row.id),
    } as ListState
    return encodeListState(value, new URL(PRODUCT_LIST_PATH, 'http://ket.local'))
  })
}
