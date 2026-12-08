import { defineIsland } from '@ketvietlab/ketjs-view'
import { defineRecordPageIsland } from '../../../../ui/record-islands.tsx'
import { CUSTOMER_KIND } from './paths.ts'
import { customerControls, customerFooter, customerResults } from './list.tsx'
import type { CustomerProps } from './types.ts'

const props = { key: 'text', source: 'text', query: 'json', search: 'json', labels: 'json' } as const
const island = (name: string, view: (props: CustomerProps) => ReturnType<typeof customerControls>) =>
  defineIsland<CustomerProps>()({ props, key: ['key'], client: 'sale-customer-list.mjs', export: name, view })

export const customerIslands = {
  'sale.customer-list-controls': island('customerControls', customerControls),
  'sale.customer-list-results': island('customerResults', customerResults),
  'sale.customer-list-footer': island('customerFooter', customerFooter),
}

export const customerPageIsland = defineRecordPageIsland({
  kind: CUSTOMER_KIND,
  client: 'sale-customer-page.mjs',
  export: 'customerPage',
})
