import type { IslandController } from '@ketvietlab/ketjs-view'
import { screenIsland } from '../../../../ui/client/screen-island.tsx'
import { workspaceBody } from './workspace.tsx'
import type { CollectionsAnswer, CollectionsProps } from './types.ts'

/** The workspace island: reads the queues for its address, then draws them. */
export const collectionsIsland = (props: CollectionsProps): IslandController =>
  screenIsland<CollectionsAnswer>(props, {
    marker: 'sale-collections',
    body: workspaceBody,
    kinds: ['sale', 'account', 'stock', 'pos'],
  })
