import type { CatalogueSource } from './source.ts'
export const permissions = {
  posture: 'permission-bearing',
  bundles: ['view', 'operate', 'approve', 'post', 'configure'],
  functions: {
    listExpenses: ['read', 'view'],
    getExpense: ['read', 'view'],
    getSettings: ['read', 'view'],
    listCategories: ['read', 'view'],
    saveExpense: ['operate', 'operate'],
    submitExpense: ['operate', 'operate'],
    cancelExpense: ['operate', 'operate'],
    approveExpense: ['approve', 'approve', 'expense.approval-audit'],
    refuseExpense: ['approve', ['approve', 'post'], 'expense.approval-audit'],
    postExpense: ['approve', 'post', 'expense.posting-audit'],
    resolveDocument: ['approve', 'post', 'expense.posting-audit'],
    saveSettings: ['configure', 'configure', 'expense.configuration-audit'],
    createCategory: ['configure', 'configure', 'expense.configuration-audit'],
  },
  exemptions: {},
} satisfies CatalogueSource
