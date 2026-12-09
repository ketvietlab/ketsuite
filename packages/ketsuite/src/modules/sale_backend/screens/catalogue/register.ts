import { defineRecordModalIsland } from '../../../../ui/record-islands.tsx'
import type { SaleGroup } from '../../group.ts'
import { variantMatrixContext } from './matrix-context.ts'
import { saleCatalogueIslands } from './island.ts'
import { renderSaleCatalogue } from './route.tsx'
import { catalogueModuleWords } from './words.ts'

/** The product catalogue a sale picks from, and the variant matrix dialog. */
export const catalogueGroup: SaleGroup = {
  islands: {
    ...saleCatalogueIslands,
    'sale.variant-matrix-modal': defineRecordModalIsland({
      kind: 'sale.variantMatrix',
      client: 'sale-variant-matrix.mjs',
      export: 'variantMatrixModal',
    }),
  },
  routes: {
    '/admin/sales/catalogue/{id}': renderSaleCatalogue,
    '/admin/sales/variant-matrix/{id}/context': variantMatrixContext,
  },
  fills: { 'backend:runtime': `{% island "sale.variant-matrix-modal" %}` },
  messages: catalogueModuleWords,
}
