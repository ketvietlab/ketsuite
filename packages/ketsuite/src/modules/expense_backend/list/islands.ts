import { defineIsland } from '@ketvietlab/ketjs-view'
import type { Props } from './shared.ts'
import { expenseControls, expenseResults, expenseFooter } from './island.tsx'
const props = { key: 'text', source: 'text', query: 'json', search: 'json', labels: 'json' } as const
const island = (name: string, view: (props: Props) => ReturnType<typeof expenseControls>) =>
  defineIsland<Props>()({ props, key: ['key'], client: 'expense-list.mjs', export: name, view })
export const expenseIslands = {
  'expense.list-controls': island('expenseControls', expenseControls),
  'expense.list-results': island('expenseResults', expenseResults),
  'expense.list-footer': island('expenseFooter', expenseFooter),
}
