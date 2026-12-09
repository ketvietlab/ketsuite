import { defineIsland } from '@ketvietlab/ketjs-view'
import { saleCatalogue } from '../../../../ui/client/sale-catalogue-view.tsx'
import type { SaleCatalogueProps } from '../../../../ui/client/sale-catalogue-view.tsx'

const props = {
  key: 'text',
  id: 'id',
  query: 'json',
  canEdit: 'bool',
  labels: 'json',
  lang: 'text',
  action: 'text',
  scope: 'json',
} as const

/**
 * The catalogue's island: the search and filter menus, the product grid and the pager under one
 * read model. It carries no row: it reads `sale.getCatalogue` itself.
 */
export const saleCatalogueIslands = {
  'sale.catalogue': defineIsland<SaleCatalogueProps>()({
    props,
    key: ['key'],
    client: 'sale-catalogue.mjs',
    export: 'saleCatalogue',
    view: saleCatalogue,
  }),
}
