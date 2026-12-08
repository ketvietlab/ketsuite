import { defineIsland } from '@ketvietlab/ketjs-view'
import { COLLECTION_ISLAND } from './paths.ts'
import type { CollectionsProps } from './types.ts'
import { collectionsIsland } from './view.tsx'

const props = { key: 'text', lang: 'text', source: 'text', href: 'text', labels: 'json' } as const

export const collectionsIslands = {
  [COLLECTION_ISLAND]: defineIsland<CollectionsProps>()({
    props,
    key: ['key'],
    client: 'sale-collections.mjs',
    export: 'collectionsIsland',
    view: collectionsIsland,
  }),
}
