import { defineIsland } from '@ketvietlab/ketjs-view'
import { OVERVIEW_ISLAND } from './paths.ts'
import type { OverviewProps } from './types.ts'
import { overviewIsland } from './view.tsx'

const props = { key: 'text', lang: 'text', source: 'text', href: 'text', labels: 'json' } as const

export const overviewIslands = {
  [OVERVIEW_ISLAND]: defineIsland<OverviewProps>()({
    props,
    key: ['key'],
    client: 'sale-overview.mjs',
    export: 'overviewIsland',
    view: overviewIsland,
  }),
}
