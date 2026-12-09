import type { IslandController } from '@ketvietlab/ketjs-view'
import { screenIsland } from '../../../../ui/client/screen-island.tsx'
import { analysisBody } from './body.tsx'
import type { AnalysisAnswer, AnalysisProps } from './types.ts'

/** The company analysis island: reads the period grouped as the address says, then draws it. */
export const analysisIsland = (props: AnalysisProps): IslandController =>
  screenIsland<AnalysisAnswer>(props, {
    marker: 'sale-analysis',
    body: analysisBody,
    kinds: ['sale', 'account'],
  })
