import { defineModule } from '@ketvietlab/ketjs'
import { models } from './models.ts'
import { functions } from './functions.ts'
import { messages } from './messages.ts'

export default defineModule({
  name: 'expense',
  version: '0.1.0',
  depends: ['sale', 'account', 'partner', 'company', 'user'],
  title: 'Expenses',
  summary:
    'Branch spends from the fund, a bank, an employee or an advance, approved and posted to the ledger.',
  category: 'Accounting',
  models,
  functions,
  messages,
})
