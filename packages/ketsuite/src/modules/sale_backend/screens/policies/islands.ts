import { defineRecordModalIsland } from '../../../../ui/record-islands.tsx'
import { defineIsland } from '@ketvietlab/ketjs-view'
import type { PolicyProps } from './types.ts'
import { policyControls, policyResults, policyFooter } from './list.tsx'
import { POLICY_KIND } from './paths.ts'
const props = { key: 'text', source: 'text', query: 'json', labels: 'json' } as const
const island = (name: string, view: typeof policyControls) =>
  defineIsland<PolicyProps>()({ props, key: ['key'], client: 'sale-policy-list.mjs', export: name, view })
export const salePolicyIslands = {
  'sale.policy-controls': island('policyControls', policyControls),
  'sale.policy-results': island('policyResults', policyResults),
  'sale.policy-footer': island('policyFooter', policyFooter),
  'sale.invoice-policy-modal': defineRecordModalIsland({
    kind: POLICY_KIND,
    client: 'sale-policy-modal.mjs',
    export: 'salePolicyModal',
  }),
}
