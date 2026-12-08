import { defineRecordModalIsland } from '../../../../ui/record-islands.tsx'
import { defineIsland } from '@ketvietlab/ketjs-view'
import type { TagProps } from './types.ts'
import { tagControls, tagResults, tagFooter } from './list.tsx'
const props = { key: 'text', lang: 'text', source: 'text', query: 'json', labels: 'json' } as const
const island = (name: string, view: typeof tagControls) =>
  defineIsland<TagProps>()({ props, key: ['key'], client: 'tag-list.mjs', export: name, view })
export const tagIslands = {
  'product.tag-controls': island('tagControls', tagControls),
  'product.tag-results': island('tagResults', tagResults),
  'product.tag-footer': island('tagFooter', tagFooter),
  'product.tag-modal': defineRecordModalIsland({
    kind: 'product.tag',
    client: 'tag-modal.mjs',
    export: 'tagModal',
  }),
}
