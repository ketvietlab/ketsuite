import { defineIsland } from '@ketvietlab/ketjs-view'
import { ANALYSIS_ISLAND, PRODUCT_ANALYSIS_ISLAND } from './paths.ts'
import { productAnalysisIsland } from './product-view.tsx'
import type { AnalysisProps } from './types.ts'
import { analysisIsland } from './view.tsx'

const props = { key: 'text', lang: 'text', source: 'text', href: 'text', labels: 'json' } as const

export const analysisIslands = {
  [ANALYSIS_ISLAND]: defineIsland<AnalysisProps>()({
    props,
    key: ['key'],
    client: 'sale-analysis.mjs',
    export: 'analysisIsland',
    view: analysisIsland,
  }),
  [PRODUCT_ANALYSIS_ISLAND]: defineIsland<AnalysisProps>()({
    props,
    key: ['key'],
    client: 'sale-product-analysis.mjs',
    export: 'productAnalysisIsland',
    view: productAnalysisIsland,
  }),
}
