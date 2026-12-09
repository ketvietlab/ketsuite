import { defineIsland } from '@ketvietlab/ketjs-view'
import type { VariantListProps } from './types.ts'
import { variantControlsView, variantFooterView, variantResultsView } from './list.tsx'

const props = {
  key: 'text',
  href: 'text',
  lang: 'text',
  query: 'json',
  read: 'text',
  labels: 'json',
} as const
const island = (name: string, view: typeof variantControlsView) =>
  defineIsland<VariantListProps>()({ props, key: ['key'], client: 'variant-list.mjs', export: name, view })

export const variantIslands = {
  'product.variant-controls': island('variantControlsView', variantControlsView),
  'product.variant-results': island('variantResultsView', variantResultsView),
  'product.variant-footer': island('variantFooterView', variantFooterView),
}
