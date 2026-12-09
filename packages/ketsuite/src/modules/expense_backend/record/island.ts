import { defineRecordPageIsland } from '../../../ui/record-islands.tsx'
export const expensePageIsland = defineRecordPageIsland({
  kind: 'expense.expense',
  client: 'expense-page.mjs',
  export: 'expensePage',
})
export const expenseSettingsIsland = defineRecordPageIsland({
  kind: 'expense.settings',
  client: 'expense-settings.mjs',
  export: 'expenseSettingsPage',
})
