import { defineRecordModalIsland } from '../../../../ui/record-islands.tsx'
import { defineIsland } from '@ketvietlab/ketjs-view'
import type { ImportProps } from './types.ts'
import { importControls, importResults, importFooter } from './list.tsx'
const props = { key: 'text', lang: 'text', source: 'text', query: 'json', labels: 'json' } as const
const island = (name: string, view: typeof importControls) =>
  defineIsland<ImportProps>()({ props, key: ['key'], client: 'import-list.mjs', export: name, view })
export const importIslands = {
  'product.import-controls': island('importControls', importControls),
  'product.import-results': island('importResults', importResults),
  'product.import-footer': island('importFooter', importFooter),
  'product.import-modal': defineRecordModalIsland({
    kind: 'product.import',
    client: 'import-modal.mjs',
    export: 'importModal',
  }),
}
