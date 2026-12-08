import { defineRecordModalIsland } from '../../../../ui/record-islands.tsx'
import { defineIsland } from '@ketvietlab/ketjs-view'
import type { UnitProps } from './types.ts'
import { unitControls, unitFooter, unitResults } from './list.tsx'

const props = { key: 'text', lang: 'text', source: 'text', query: 'json', labels: 'json' } as const
const island = (name: string, view: typeof unitControls) =>
  defineIsland<UnitProps>()({ props, key: ['key'], client: 'uom-list.mjs', export: name, view })

export const unitIslands = {
  'product.uom-controls': island('unitControls', unitControls),
  'product.uom-results': island('unitResults', unitResults),
  'product.uom-footer': island('unitFooter', unitFooter),
  'product.uom-modal': defineRecordModalIsland({
    kind: 'product.uom',
    client: 'uom-modal.mjs',
    export: 'uomModal',
  }),
}
