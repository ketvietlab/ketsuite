import { defineRecordModalIsland } from '../../../../ui/record-islands.tsx'
import { defineIsland } from '@ketvietlab/ketjs-view'
import type { TagProps } from './types.ts'
import { tagControls, tagResults, tagFooter } from './list.tsx'
import { TAG_KIND } from './paths.ts'
const props = { key: 'text', source: 'text', query: 'json', labels: 'json' } as const
const island = (name: string, view: typeof tagControls) =>
  defineIsland<TagProps>()({ props, key: ['key'], client: 'sale-tag-list.mjs', export: name, view })
export const saleTagIslands = {
  'sale.tag-controls': island('tagControls', tagControls),
  'sale.tag-results': island('tagResults', tagResults),
  'sale.tag-footer': island('tagFooter', tagFooter),
  'sale.tag-modal': defineRecordModalIsland({
    kind: TAG_KIND,
    client: 'sale-tag-modal.mjs',
    export: 'saleTagModal',
  }),
}
