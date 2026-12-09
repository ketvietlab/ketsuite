import { defineModule } from '@ketvietlab/ketjs'
import { routes } from './routes.ts'
import { expensePageIsland, expenseSettingsIsland } from './record/island.ts'
import { expenseIslands } from './list/islands.ts'

export default defineModule({
  name: 'expense_backend',
  version: '0.1.0',
  depends: ['expense', 'sale_backend', 'backend'],
  title: 'Expense screens',
  category: 'Accounting',
  assets: new URL('./client/', import.meta.url),
  islands: {
    ...expenseIslands,
    'expense.record': expensePageIsland,
    'expense.settings': expenseSettingsIsland,
  },
  menus: {
    // Daily work for a branch: on the sales sidebar beside Collections.
    'sale.expenses': {
      parent: 'sale',
      label: 'expense.title',
      path: '/admin/sales/expenses',
      needs: 'expense.listExpenses',
      sequence: 1029,
    },
    // Configuration is behind the gear, in the sales block of the settings page.
    'sale.expenseSettings': {
      parent: 'admin.sale',
      label: 'expense.settings',
      path: '/admin/sales/expense-settings',
      needs: 'expense.getSettings',
      for: ['expense.saveSettings'],
      sequence: 2010,
    },
  },
  routes,
})
