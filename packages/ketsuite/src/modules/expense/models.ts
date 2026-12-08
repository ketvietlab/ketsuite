import type { ModelDef } from '@ketvietlab/ketjs'

/**
 * What a branch spends on running itself (#1966 "Khoản chi"): a category that names
 * its expense account, the money it came from, and the document that proves it.
 * Posting reuses the branch fund and collection ledger, so a fund spend lowers the
 * same balance a count and a hand-in read.
 */
export const models: Record<string, ModelDef> = {
  /** One row per company and year: the gate for numbering and every state change. */
  Sequence: { scope: 'company', fields: { id: 'id', last: 'int', revision: 'int' } },
  Settings: {
    scope: 'company',
    fields: {
      id: 'id',
      /** The general journal for spends paid from an employee's pocket or advance. */
      journalId: 'ref:account.Journal?',
      /** What the company owes an employee who paid (3388). */
      payableAccountId: 'ref:account.Account?',
      /** What an employee holds as an advance (141). */
      advanceAccountId: 'ref:account.Account?',
      revision: 'int',
    },
  },
  Category: {
    scope: 'company',
    fields: {
      id: 'id',
      name: 'text',
      nameKey: 'text',
      accountId: 'ref:account.Account',
      sequence: 'int',
      active: 'bool',
    },
    indexes: { name: { fields: ['companyId', 'nameKey'], unique: true } },
  },
  Expense: {
    scope: 'company',
    fields: {
      id: 'id',
      name: 'text',
      date: 'date',
      branchId: 'ref:company.Branch',
      categoryId: 'ref:expense.Category',
      ref: 'text',
      amount: 'decimal',
      taxId: 'ref:account.Tax?',
      vatAmount: 'decimal',
      source: 'text',
      fundId: 'ref:sale.BranchFund?',
      bankAccountId: 'ref:account.BankAccount?',
      employeePartnerId: 'ref:partner.Partner?',
      document: 'text',
      invoiceNumber: 'text?',
      noInvoice: 'text?',
      sellerName: 'text?',
      sellerIdNumber: 'text?',
      sellerAddress: 'text?',
      sellerTaxCode: 'text?',
      note: 'text?',
      state: 'text',
      reason: 'text?',
      createdBy: 'text',
      createdAt: 'datetime',
      submittedBy: 'text?',
      submittedAt: 'datetime?',
      approvedBy: 'text?',
      approvedAt: 'datetime?',
      postedBy: 'text?',
      postedAt: 'datetime?',
      resolvedBy: 'text?',
      moveId: 'ref:account.Move?',
      signature: 'text',
      revision: 'int',
    },
    indexes: {
      listing: { fields: ['companyId', 'state', 'date'] },
      branch: { fields: ['companyId', 'branchId', 'date'] },
      name: { fields: ['companyId', 'name'] },
    },
  },
}
