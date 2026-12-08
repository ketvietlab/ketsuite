import { defineRecordModalIsland } from '../../../../ui/record-islands.tsx'
import { defineIsland } from '@ketvietlab/ketjs-view'
import { productList, productListControls, productListFooter } from './list.tsx'
import { PRODUCT_LIST_KEY } from './paths.ts'
import type { ProductListProps } from './types.ts'

const props = {
  read: 'text',
  href: 'text',
  timezone: 'text',
  lang: 'text',
  pageSize: 'int',
  labels: 'json',
  search: 'json',
  createHref: 'text?',
  bulk: 'json?',
  images: 'bool?',
} as const

// The catalogue (`/admin/product/templates`): three islands over one paged read and one
// store, which the server renders in its loading state (./list.tsx, ./read.ts). A new URL from
// the shell is a new list; the same one keeps the island and its rows.
const island = (name: string, view: typeof productList) =>
  defineIsland<ProductListProps>()({
    props,
    key: PRODUCT_LIST_KEY,
    client: 'product-list.mjs',
    export: name,
    view,
  })

export const productListIslands = {
  'product.template-list-controls': island('productListControls', productListControls),
  'product.template-list': island('productList', productList),
  'product.template-list-footer': island('productListFooter', productListFooter),
  'product.filter-modal': defineRecordModalIsland({
    kind: 'product.savedFilter',
    client: 'filter-modal.mjs',
    export: 'filterModal',
  }),
  'product.bulk-modal': defineRecordModalIsland({
    kind: 'product.bulkEdit',
    client: 'bulk-modal.mjs',
    export: 'bulkModal',
  }),
}
