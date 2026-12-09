import { defineRecordModalIsland } from '../../../../ui/record-islands.tsx'
import { defineIsland } from '@ketvietlab/ketjs-view'
import type { CategoryProps } from './types.ts'
import { categoryControls, categoryResults, categoryFooter } from './list.tsx'
const props = { key: 'text', lang: 'text', source: 'text', query: 'json', labels: 'json' } as const
const island = (name: string, view: typeof categoryControls) =>
  defineIsland<CategoryProps>()({ props, key: ['key'], client: 'category-list.mjs', export: name, view })
export const categoryIslands = {
  'product.category-controls': island('categoryControls', categoryControls),
  'product.category-results': island('categoryResults', categoryResults),
  'product.category-footer': island('categoryFooter', categoryFooter),
  'product.category-modal': defineRecordModalIsland({
    kind: 'product.category',
    client: 'category-modal.mjs',
    export: 'categoryModal',
  }),
}
