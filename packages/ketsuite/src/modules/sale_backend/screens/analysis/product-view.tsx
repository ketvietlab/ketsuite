import type { IslandController } from '@ketvietlab/ketjs-view'
import { screenIsland } from '../../../../ui/client/screen-island.tsx'
import { productAnalysisBody } from './product-body.tsx'
import type { AnalysisProps, ProductAnalysisAnswer } from './types.ts'

/** One product's sales island: reads a row per variant for the product in the address. */
export const productAnalysisIsland = (props: AnalysisProps): IslandController =>
  screenIsland<ProductAnalysisAnswer>(props, {
    marker: 'sale-product-analysis',
    body: productAnalysisBody,
    kinds: ['sale', 'product'],
  })
