import { KetError, defineFn, translator, type Ctx, type Row } from '@ketvietlab/ketjs'
import { ledgerOf } from '../account/ledger.ts'
import { minorText, moneyMinor } from '../account/money.ts'
import { companyCivilDate } from '../company/civil-date.ts'
import { AUTHORIZATION_READ_EFFECTS } from '../user/authorization.ts'
import { COLLECTION_LEDGER_EFFECTS } from '../sale/collection/ledger.ts'
import { ours } from '../sale/shared/scope.ts'
import {
  approveExpenseHandler,
  bankAccountsOf,
  branchesOf,
  cancelExpenseHandler,
  commandsFor,
  createCategoryHandler,
  employeesOf,
  expenseLines,
  expenseOf,
  expenseWarnings,
  ExpenseRefusal,
  fundOfBranch,
  nameKey,
  postExpenseHandler,
  purchaseTaxesOf,
  refuseExpenseHandler,
  resolveDocumentHandler,
  rightsOf,
  saveExpenseHandler,
  saveSettingsHandler,
  settingsOf,
  submitExpenseHandler,
} from './domain.ts'

export const EXPENSE_READ_EFFECTS = [
  ...new Set([
    ...AUTHORIZATION_READ_EFFECTS,
    'read:expense.Expense',
    'read:expense.Category',
    'read:expense.Settings',
    'read:expense.Sequence',
    'read:sale.BranchFund',
    'read:company.Company',
    'read:company.Branch',
    'read:account.Account',
    'read:account.Journal',
    'read:account.Tax',
    'read:account.BankAccount',
    'read:account.Move',
    'read:account.MoveLine',
    'read:partner.Partner',
    'read:user.User',
    'read:user.Membership',
  ]),
]
export const EXPENSE_WRITE_EFFECTS = [
  ...new Set([
    ...EXPENSE_READ_EFFECTS,
    ...COLLECTION_LEDGER_EFFECTS,
    'write:expense.Expense',
    'write:expense.Sequence',
  ]),
]
const SETTINGS_EFFECTS = [...EXPENSE_WRITE_EFFECTS, 'write:expense.Category', 'write:expense.Settings']

const commandOutput = {
  ok: 'bool',
  id: 'id?',
  name: 'text?',
  state: 'text?',
  revision: 'int?',
  moveId: 'text?',
  duplicate: 'bool?',
  errors: 'json?',
} as const
const draftInput = {
  id: 'id',
  expectedRevision: 'int',
  date: 'date',
  branchId: 'id',
  categoryId: 'id',
  ref: 'text',
  amount: 'decimal',
  taxId: 'id?',
  source: 'text',
  bankAccountId: 'id?',
  employeePartnerId: 'id?',
  document: 'text',
  invoiceNumber: 'text?',
  noInvoice: 'text?',
  sellerName: 'text?',
  sellerIdNumber: 'text?',
  sellerAddress: 'text?',
  sellerTaxCode: 'text?',
  note: 'text?',
} as const
const decision = { id: 'id', expectedRevision: 'int' } as const
const withReason = { ...decision, reason: 'text' } as const

/** The choices a spend's form offers, each already narrowed to what saving accepts. */
export async function expenseChoices(ctx: Ctx) {
  const branches = await branchesOf(ctx)
  const funds = new Set<string>()
  for (const branch of branches) if (await fundOfBranch(ctx, branch.id)) funds.add(String(branch.id))
  const accounts = new Map((await ours(ctx, 'account.Account')).map((row) => [String(row.id), row] as const))
  return {
    branches: branches.map((row) => ({ value: row.id, label: row.name, fund: funds.has(String(row.id)) })),
    categories: (await ours(ctx, 'expense.Category', { active: true }))
      .sort((a, b) => Number(a.sequence) - Number(b.sequence))
      .map((row) => ({
        value: row.id,
        label: row.name,
        account: accounts.get(String(row.accountId))?.code ?? '',
      })),
    bankAccounts: (await bankAccountsOf(ctx)).map((row) => ({ value: row.id, label: row.name })),
    employees: (await employeesOf(ctx)).map((row) => ({ value: row.id, label: row.name })),
    taxes: (await purchaseTaxesOf(ctx)).map((row) => ({ value: row.id, label: row.name, rate: row.amount })),
  }
}

const names = async (ctx: Ctx) => {
  const branches = new Map(
    (await ctx.db.select('company.Branch', { companyId: ctx.scope.company })).map(
      (row) => [String(row.id), String(row.name)] as const,
    ),
  )
  const categories = new Map(
    (await ours(ctx, 'expense.Category')).map((row) => [String(row.id), String(row.name)] as const),
  )
  return { branches, categories }
}

const LIST_FILTERS = [
  'draft',
  'submitted',
  'approved',
  'posted',
  'refused',
  'cancel',
  'awaiting',
  'list02',
  'mine',
]

/** A page of spends in the reader's branches, newest first. */
export async function listExpenses(ctx: Ctx, args: Row) {
  const { scale } = await ledgerOf(ctx)
  const filter = LIST_FILTERS.includes(String(args.filter)) ? String(args.filter) : ''
  const search = String(args.search ?? '')
    .trim()
    .toLocaleLowerCase('vi')
  const { branches, categories } = await names(ctx)
  const allowed = new Set((await branchesOf(ctx)).map((row) => String(row.id)))
  const rows = (await ours(ctx, 'expense.Expense'))
    .filter((row) => allowed.has(String(row.branchId)))
    .filter((row) => !args.branchId || row.branchId === args.branchId)
    .filter((row) => {
      if (!filter) return true
      if (filter === 'awaiting') return row.state === 'posted' && row.document === 'awaiting'
      if (filter === 'list02')
        return row.state === 'posted' && row.document === 'none' && row.noInvoice === 'list02'
      if (filter === 'mine') return row.createdBy === ctx.actor
      return row.state === filter
    })
    .map((row) => ({
      id: row.id,
      name: row.name,
      date: row.date,
      branchId: row.branchId,
      branch: branches.get(String(row.branchId)) ?? '',
      categoryId: row.categoryId,
      category: categories.get(String(row.categoryId)) ?? '',
      ref: row.ref,
      source: row.source,
      document: row.document,
      noInvoice: row.noInvoice ?? null,
      sellerName: row.sellerName ?? null,
      sellerIdNumber: row.sellerIdNumber ?? null,
      sellerAddress: row.sellerAddress ?? null,
      amount: minorText(moneyMinor(row.amount, scale), scale),
      vatAmount: minorText(moneyMinor(row.vatAmount ?? 0, scale), scale),
      total: minorText(moneyMinor(row.amount, scale) + moneyMinor(row.vatAmount ?? 0, scale), scale),
      state: row.state,
      revision: row.revision,
    }))
    .filter(
      (row) =>
        !search ||
        [row.name, row.ref, row.sellerName, row.branch, row.category].some((value) =>
          String(value ?? '')
            .toLocaleLowerCase('vi')
            .includes(search),
        ),
    )
    .sort(
      (a, b) => String(b.date).localeCompare(String(a.date)) || String(b.name).localeCompare(String(a.name)),
    )
  const offset = Math.max(0, Number(args.offset) || 0),
    limit = Math.min(200, Math.max(1, Number(args.limit) || 50))
  return { rows: rows.slice(offset, offset + limit), total: rows.length, offset, limit }
}

/** A spend as its page reads it: values, choices, the entry posting writes, warnings and commands. */
export async function getExpense(ctx: Ctx, args: Row) {
  const rights = await rightsOf(ctx)
  const choices = await expenseChoices(ctx)
  let row: Row | null = null
  if (args.id) {
    try {
      row = await expenseOf(ctx, args.id)
    } catch (error) {
      if (error instanceof ExpenseRefusal) return null
      throw error
    }
  }
  const { scale } = await ledgerOf(ctx)
  const accounts = new Map(
    (await ours(ctx, 'account.Account')).map((value) => [String(value.id), value] as const),
  )
  const preview = row ? await expenseLines(ctx, row) : null
  const move = row?.moveId ? (await ours(ctx, 'account.Move', { id: row.moveId }))[0] : undefined
  const { branches, categories } = await names(ctx)
  const people = new Map(
    (await ctx.db.select('user.User')).map(
      (value) => [String(value.id), String(value.name ?? value.login)] as const,
    ),
  )
  return {
    expense: row && {
      ...row,
      branch: branches.get(String(row.branchId)) ?? '',
      category: categories.get(String(row.categoryId)) ?? '',
      total: minorText(moneyMinor(row.amount, scale) + moneyMinor(row.vatAmount ?? 0, scale), scale),
      createdByName: people.get(String(row.createdBy)) ?? '',
      approvedByName: people.get(String(row.approvedBy)) ?? '',
      postedByName: people.get(String(row.postedBy)) ?? '',
    },
    lines:
      preview?.lines.map((line) => ({
        accountId: line.accountId,
        account: line.accountId
          ? `${accounts.get(String(line.accountId))?.code ?? ''} ${accounts.get(String(line.accountId))?.name ?? ''}`.trim()
          : '',
        debit: minorText(line.debit, scale),
        credit: minorText(line.credit, scale),
      })) ?? [],
    configured: preview ? Boolean(preview.journalId && preview.lines.every((line) => line.accountId)) : true,
    entry: move ? { id: move.id, name: move.name, state: move.state } : null,
    warnings: row ? await expenseWarnings(ctx, row) : [],
    commands: commandsFor(ctx, row, rights),
    rights,
    choices,
    // The accounts a new category may post to, for whoever may create one from the picker.
    accounts: rights.configure ? accountChoices([...accounts.values()]) : [],
    today: await companyCivilDate(ctx),
  }
}

const accountChoices = (rows: Row[]) =>
  rows
    .filter((row) => row.active !== false)
    .sort((a, b) => String(a.code).localeCompare(String(b.code)))
    .map((row) => ({ value: row.id, label: `${row.code} ${row.name}` }))

/**
 * The categories the expense form's picker searches: active ones by name (accent and case
 * blind), each described by its account code; `id` also resolves a chosen category that
 * was archived since, so a saved spend keeps its label.
 */
export async function listCategories(ctx: Ctx, args: Row) {
  const wanted = args.id ? String(args.id) : null
  const fold = (value: unknown) => nameKey(value).normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd')
  const search = fold(args.search ?? '')
  const limit = Math.min(Math.max(Number(args.limit) || 50, 1), 100)
  const accounts = new Map((await ours(ctx, 'account.Account')).map((row) => [String(row.id), row] as const))
  return (await ours(ctx, 'expense.Category'))
    .filter((row) => (wanted ? String(row.id) === wanted : row.active !== false))
    .filter((row) => !search || fold(row.name).includes(search))
    .sort((a, b) => Number(a.sequence) - Number(b.sequence))
    .slice(0, limit)
    .map((row) => ({ id: row.id, name: row.name, account: accounts.get(String(row.accountId))?.code ?? '' }))
}

/** A refusal is thrown in the caller's language: the picker shows an error it is answered with. */
async function createCategory(ctx: Ctx, args: Row) {
  const say = translator(ctx.manifest, args.lang === 'en' ? 'en' : 'vi')
  try {
    return await createCategoryHandler(ctx, args)
  } catch (error) {
    if (error instanceof ExpenseRefusal)
      throw new KetError({
        code: 'E_EXPENSE_CATEGORY_REFUSED',
        module: 'expense',
        message: say(`expense.error.${error.key}`),
      })
    throw error
  }
}

export async function getSettings(ctx: Ctx) {
  const settings = await settingsOf(ctx)
  const accounts = (await ours(ctx, 'account.Account')).filter((row) => row.active !== false)
  return {
    settings,
    rights: await rightsOf(ctx),
    categories: (await ours(ctx, 'expense.Category'))
      .sort((a, b) => Number(a.sequence) - Number(b.sequence))
      .map((row) => ({ id: row.id, name: row.name, accountId: row.accountId, active: row.active })),
    accounts: accountChoices(accounts),
    journals: (await ours(ctx, 'account.Journal', { type: 'general' }))
      .filter((row) => row.active !== false)
      .map((row) => ({ value: row.id, label: row.name })),
  }
}

export const functions = {
  listExpenses: defineFn({
    input: {
      filter: 'text?',
      search: 'text?',
      branchId: 'id?',
      offset: 'int?',
      limit: 'int?',
    },
    effects: EXPENSE_READ_EFFECTS,
    handler: listExpenses,
    agent: true,
  }),
  getExpense: defineFn({
    input: { id: 'id?' },
    effects: EXPENSE_READ_EFFECTS,
    handler: getExpense,
    agent: true,
  }),
  getSettings: defineFn({ input: {}, effects: EXPENSE_READ_EFFECTS, handler: getSettings }),
  listCategories: defineFn({
    input: { search: 'text?', limit: 'int?', id: 'id?' },
    effects: EXPENSE_READ_EFFECTS,
    handler: listCategories,
  }),
  createCategory: defineFn({
    input: { id: 'id', name: 'text', accountId: 'id?', lang: 'text?' },
    output: { id: 'id', name: 'text', created: 'bool' },
    effects: SETTINGS_EFFECTS,
    handler: createCategory,
    idempotent: true,
  }),
  saveSettings: defineFn({
    input: {
      expectedRevision: 'int',
      journalId: 'id?',
      payableAccountId: 'id?',
      advanceAccountId: 'id?',
      categories: 'json',
    },
    output: { ok: 'bool', id: 'id?', revision: 'int?', errors: 'json?' },
    effects: SETTINGS_EFFECTS,
    handler: saveSettingsHandler,
    idempotent: true,
  }),
  saveExpense: defineFn({
    input: draftInput,
    output: commandOutput,
    effects: EXPENSE_WRITE_EFFECTS,
    handler: saveExpenseHandler,
    idempotent: true,
    agent: true,
  }),
  submitExpense: defineFn({
    input: draftInput,
    output: commandOutput,
    effects: EXPENSE_WRITE_EFFECTS,
    handler: submitExpenseHandler,
    idempotent: true,
    agent: true,
  }),
  approveExpense: defineFn({
    input: decision,
    output: commandOutput,
    effects: EXPENSE_WRITE_EFFECTS,
    handler: approveExpenseHandler,
    idempotent: true,
  }),
  refuseExpense: defineFn({
    input: withReason,
    output: commandOutput,
    effects: EXPENSE_WRITE_EFFECTS,
    handler: refuseExpenseHandler,
    idempotent: true,
  }),
  cancelExpense: defineFn({
    input: withReason,
    output: commandOutput,
    effects: EXPENSE_WRITE_EFFECTS,
    handler: cancelExpenseHandler,
    idempotent: true,
    agent: true,
  }),
  postExpense: defineFn({
    input: decision,
    output: commandOutput,
    effects: EXPENSE_WRITE_EFFECTS,
    handler: postExpenseHandler,
    idempotent: true,
  }),
  resolveDocument: defineFn({
    input: {
      ...decision,
      document: 'text',
      invoiceNumber: 'text?',
      noInvoice: 'text?',
      sellerName: 'text?',
      sellerIdNumber: 'text?',
    },
    output: commandOutput,
    effects: EXPENSE_WRITE_EFFECTS,
    handler: resolveDocumentHandler,
    idempotent: true,
  }),
}
