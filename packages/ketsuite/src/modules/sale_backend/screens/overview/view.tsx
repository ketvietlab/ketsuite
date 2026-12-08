import type { IslandController } from '@ketvietlab/ketjs-view'
import { screenIsland } from '../../../../ui/client/screen-island.tsx'
import { overviewBody } from './body.tsx'
import type { OverviewAnswer, OverviewProps } from './types.ts'

/** The overview island: reads the counters and the month for its address, then draws them. */
export const overviewIsland = (props: OverviewProps): IslandController =>
  screenIsland<OverviewAnswer>(props, {
    marker: 'sale-overview',
    body: overviewBody,
    kinds: ['sale', 'account'],
  })
