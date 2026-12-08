import { defineRecordModalIsland } from '../../../../ui/record-islands.tsx'
import { defineIsland } from '@ketvietlab/ketjs-view'
import type { AttributeProps } from './types.ts'
import { attributeControls, attributeResults, attributeFooter } from './list.tsx'
const props = { key: 'text', lang: 'text', source: 'text', query: 'json', labels: 'json' } as const
const island = (name: string, view: typeof attributeControls) =>
  defineIsland<AttributeProps>()({
    props,
    key: ['key'],
    client: 'attribute-list.mjs',
    export: name,
    view,
  })
export const attributeIslands = {
  'product.attribute-controls': island('attributeControls', attributeControls),
  'product.attribute-results': island('attributeResults', attributeResults),
  'product.attribute-footer': island('attributeFooter', attributeFooter),
  'product.attribute-modal': defineRecordModalIsland({
    kind: 'product.attribute',
    client: 'attribute-modal.mjs',
    export: 'attributeModal',
  }),
}
