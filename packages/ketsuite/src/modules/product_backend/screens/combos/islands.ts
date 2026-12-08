import { defineRecordModalIsland } from '../../../../ui/record-islands.tsx'
import { defineIsland } from '@ketvietlab/ketjs-view'
import type { ComboProps } from './types.ts'
import { comboControls, comboResults, comboFooter } from './list.tsx'
const props = { key: 'text', lang: 'text', source: 'text', query: 'json', labels: 'json' } as const
const island = (name: string, view: typeof comboControls) =>
  defineIsland<ComboProps>()({ props, key: ['key'], client: 'combo-list.mjs', export: name, view })
export const comboIslands = {
  'product.combo-controls': island('comboControls', comboControls),
  'product.combo-results': island('comboResults', comboResults),
  'product.combo-footer': island('comboFooter', comboFooter),
  'product.combo-modal': defineRecordModalIsland({
    kind: 'product.combo',
    client: 'combo-modal.mjs',
    export: 'comboModal',
  }),
}
