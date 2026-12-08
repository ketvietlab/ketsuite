// The product list, as three client islands over one paged read (design system:
// "Collections are client islands"; the read is ./read.ts): the query controls in the
// page's controls slot, the rows in its body and the pager in its footer, sharing one store.
//
// The server renders the frame and the loading state; the first client render is the
// same markup, so hydration adopts it, and the results island then reads the first page. The
// query lives in the URL: the read parses it and answers with every link the list shows,
// so following a filter, a sort header, a group toggle or the pager is a `pushState` and
// one read, never a page load. Back reads the URL and writes nothing.
import type { IslandController } from '@ketvietlab/ketjs-view'
import { listControls } from './controls.tsx'
import { listFooter } from './footer.tsx'
import { listResults } from './results.tsx'
import { createListStore } from './store.ts'
import type { ListStore } from './store.ts'
import type { ProductListProps } from './types.ts'

// The server renders each island once per request; the browser shares one store between
// the three islands of a list, keyed as the islands are (PRODUCT_LIST_KEY). A store is
// released when its results island unmounts, so the registry holds live lists only.
const stores = new Map<string, ListStore>()
const storeOf = (props: ProductListProps): ListStore => {
  if (typeof document === 'undefined') return createListStore(props, () => {})
  const key = `${props.read}\n${props.href}`
  const known = stores.get(key)
  if (known) return known
  const made: ListStore = createListStore(props, () => {
    if (stores.get(key) === made) stores.delete(key)
  })
  stores.set(key, made)
  return made
}

/** The list's query controls, in the page's controls slot. */
export const productListControls = (props: ProductListProps): IslandController => listControls(storeOf(props))
/** The list's rows or cards and their states, in the page's body. */
export const productList = (props: ProductListProps): IslandController => listResults(storeOf(props))
/** The list's pager, in the page's footer. */
export const productListFooter = (props: ProductListProps): IslandController => listFooter(storeOf(props))
