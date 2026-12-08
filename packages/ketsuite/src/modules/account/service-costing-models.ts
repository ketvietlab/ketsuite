import type { ModelDef } from '@ketvietlab/ketjs'

export const serviceCostingModels: Record<string, ModelDef> = {
  ServiceCostObject: {
    scope: 'company',
    fields: { id: 'id', code: 'text', name: 'text', createdAt: 'datetime' },
    indexes: { code: { fields: ['companyId', 'code'], unique: true } },
  },
  CostingFence: { scope: 'company', fields: { id: 'id', revision: 'int' } },
  CostSourceClaim: {
    scope: 'company',
    fields: { id: 'id', runId: 'ref:account.CostRun', lineId: 'ref:account.MoveLine', active: 'bool' },
  },
  ServiceCostProposal: {
    scope: 'company',
    fields: {
      id: 'id',
      runId: 'ref:account.CostRun',
      kind: 'text',
      state: 'text',
      requestHash: 'text',
      accountingDate: 'date',
      journalId: 'ref:account.Journal',
      wipAccountId: 'ref:account.Account',
      expenseAccountId: 'ref:account.Account',
      snapshot: 'json',
      moveId: 'ref:account.Move?',
      reversalMoveId: 'ref:account.Move?',
      createdBy: 'text?',
      approvedBy: 'text?',
      createdAt: 'datetime',
      approvedAt: 'datetime?',
    },
  },
}
