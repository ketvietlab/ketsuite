import type { Ctx, Row } from '@ketvietlab/ketjs'
import { DraftMoveBoundaryError } from '../account/draft-moves.ts'
import { ledgerOf } from '../account/ledger.ts'
import { minorText, moneyMinor, percentOfMinor } from '../account/money.ts'
import { companyCivilDate } from '../company/civil-date.ts'
import { effectiveFunctionKeys } from '../user/authorization.ts'
import { branchFundBalance } from '../sale/collection/funds.ts'
import { CollectionRefusal, postCollectionEntry } from '../sale/collection/ledger.ts'
import { company, companyKey, ours } from '../sale/shared/scope.ts'

export const EXPENSE_SOURCES = ['fund', 'bank', 'employee', 'advance'] as const
export const EXPENSE_DOCUMENTS = ['einvoice', 'paper', 'awaiting', 'none'] as const
/** Without an invoice a spend is on the purchase list 02/TNDN, or a cost the tax return does not deduct. */
export const NO_INVOICE = ['list02', 'nonDeductible'] as const
export const EXPENSE_STATES = ['draft', 'submitted', 'approved', 'posted', 'refused', 'cancel'] as const
/** From this, paid in cash to one seller in one day, a spend must go through a bank to count as a cost. */
export const NON_CASH_LIMIT = 5_000_000n

export class ExpenseRefusal extends Error {
  readonly field: string
  readonly key: string
  constructor(field: string, key: string) {
    super(key)
    this.field = field
    this.key = key
  }
}
export const refuse = (field: string, key: string): never => {
  throw new ExpenseRefusal(field, key)
}
const now = () => new Date().toISOString()
const text = (value: unknown, max = 200) =>
  String(value ?? '')
    .trim()
    .slice(0, max)
export const nameKey = (value: unknown) =>
  String(value ?? '')
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('vi')

/** A refusal is a result the form shows; any other error is a defect and propagates. */
export async function expenseCommand(ctx: Ctx, body: (tx: Ctx) => Promise<Row>): Promise<Row> {
  try {
    return await ctx.tx(async (tx) => {
      // One gate per company: a contender waits, then reads the committed spend and its revision.
      const id = companyKey(tx, 'expense')
      await tx.db.insertIfAbsent('expense.Sequence', { id, last: 0, revision: 0 })
      await tx.db.update('expense.Sequence', { id }, { revision: 0 })
      return body(tx)
    })
  } catch (error) {
    if (error instanceof ExpenseRefusal)
      return { ok: false, errors: [{ field: error.field, messageKey: `expense.error.${error.key}` }] }
    if (error instanceof CollectionRefusal)
      return {
        ok: false,
        errors: [
          {
            field: error.field,
            messageKey: `expense.error.${['periodLocked', 'configuration'].includes(error.key) ? error.key : 'posting'}`,
          },
        ],
      }
    if (error instanceof DraftMoveBoundaryError)
      return { ok: false, errors: [{ field: error.field, messageKey: 'expense.error.posting' }] }
    throw error
  }
}

/** The year's numbering row, read under the company gate. */
async function sequenceOf(tx: Ctx, year: string) {
  const id = companyKey(tx, 'expense', year)
  await tx.db.insertIfAbsent('expense.Sequence', { id, last: 0, revision: 0 })
  return (await ours(tx, 'expense.Sequence', { id }))[0]!
}
/** The collections gate: a fund spend reads and lowers the balance hand-ins and counts read. */
async function fundGate(tx: Ctx) {
  const id = companyKey(tx, 'collections')
  await tx.db.insertIfAbsent('sale.CollectionLock', { id, revision: 0 })
  await tx.db.update('sale.CollectionLock', { id }, { revision: 0 })
}

export type Rights = { view: boolean; operate: boolean; approve: boolean; post: boolean; configure: boolean }
export async function rightsOf(ctx: Ctx): Promise<Rights> {
  if (!ctx.actor) return { view: false, operate: false, approve: false, post: false, configure: false }
  const keys = await effectiveFunctionKeys(ctx, ctx.actor)
  const has = (fn: string) => keys === null || keys.includes(`expense.${fn}`)
  return {
    view: has('listExpenses'),
    operate: has('saveExpense'),
    approve: has('approveExpense'),
    post: has('postExpense'),
    configure: has('saveSettings'),
  }
}

/** The branches a reader works in: all of the company's, or those the session is narrowed to. */
export async function branchesOf(ctx: Ctx): Promise<Row[]> {
  const rows = await ctx.db.select('company.Branch', { companyId: company(ctx) })
  return rows
    .filter((row) => row.active !== false)
    .filter((row) => !ctx.scope.branches || ctx.scope.branches.includes(String(row.id)))
    .sort((a, b) => String(a.name).localeCompare(String(b.name), 'vi'))
}
const inScope = (ctx: Ctx, branchId: unknown) =>
  !ctx.scope.branches || ctx.scope.branches.includes(String(branchId))

/** A spend of this company in a branch the reader works in; another branch's spend does not exist for them. */
export async function expenseOf(ctx: Ctx, id: unknown): Promise<Row> {
  const row = (await ours(ctx, 'expense.Expense', { id }))[0]
  if (!row || !inScope(ctx, row.branchId)) refuse('id', 'missing')
  return row!
}

export async function settingsOf(ctx: Ctx): Promise<Row> {
  return (
    (await ours(ctx, 'expense.Settings', { id: companyKey(ctx, 'expense') }))[0] ?? {
      id: companyKey(ctx, 'expense'),
      journalId: null,
      payableAccountId: null,
      advanceAccountId: null,
      revision: 0,
    }
  )
}

/** Employees are the partners of the company's active members. */
export async function employeesOf(ctx: Ctx): Promise<Row[]> {
  const members = new Set(
    (await ctx.db.select('user.Membership', { companyId: company(ctx) })).map((row) => String(row.userId)),
  )
  const people = (await ctx.db.select('user.User')).filter(
    (row) => row.active !== false && row.partnerId && members.has(String(row.id)),
  )
  const partners = new Map(
    (await ctx.db.select('partner.Partner')).map((row) => [String(row.id), row] as const),
  )
  const seen = new Set<string>()
  return people.flatMap((person) => {
    const id = String(person.partnerId)
    if (seen.has(id)) return []
    seen.add(id)
    return [{ id, name: partners.get(id)?.name ?? person.name ?? person.login }]
  })
}

export async function purchaseTaxesOf(ctx: Ctx, day?: string): Promise<Row[]> {
  return (await ours(ctx, 'account.Tax', { active: true })).filter(
    (row) =>
      row.typeTaxUse === 'purchase' &&
      row.amountType === 'percent' &&
      row.priceInclude !== true &&
      (!day ||
        ((!row.validFrom || String(row.validFrom) <= day) && (!row.validTo || String(row.validTo) >= day))),
  )
}

export async function bankAccountsOf(ctx: Ctx): Promise<Row[]> {
  const { currency } = await ledgerOf(ctx)
  const journals = new Map((await ours(ctx, 'account.Journal')).map((row) => [String(row.id), row] as const))
  return (await ours(ctx, 'account.BankAccount', { active: true })).filter((row) => {
    const journal = journals.get(String(row.journalId))
    return row.currency === currency && journal?.type === 'bank' && journal.active !== false
  })
}

export async function fundOfBranch(ctx: Ctx, branchId: unknown): Promise<Row | undefined> {
  return (await ours(ctx, 'sale.BranchFund', { branchId })).find((row) => row.active !== false)
}

function amountOf(value: unknown, scale: number): bigint {
  let amount: bigint
  try {
    amount = moneyMinor(value, scale)
  } catch {
    return refuse('amount', 'amount')
  }
  if (amount <= 0n || amount >= 10n ** BigInt(15 + scale)) refuse('amount', 'amount')
  return amount
}
function dayOf(value: unknown): string {
  const day = text(value, 10)
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    Number.isNaN(Date.parse(day)) ||
    new Date(day).toISOString().slice(0, 10) !== day
  )
    refuse('date', 'date')
  return day
}

/** Everything a draft carries, checked against the company's own rows. */
async function draftValues(ctx: Ctx, args: Row) {
  const { scale } = await ledgerOf(ctx)
  const date = dayOf(args.date)
  if (date > (await companyCivilDate(ctx))) refuse('date', 'future')
  const branch = (await branchesOf(ctx)).find((row) => row.id === args.branchId)
  if (!branch) refuse('branchId', 'branch')
  const category = (await ours(ctx, 'expense.Category', { id: args.categoryId }))[0]
  if (!category || category.active === false) refuse('categoryId', 'category')
  const ref = text(args.ref)
  if (!ref) refuse('ref', 'required')
  const amount = amountOf(args.amount, scale)
  const source = text(args.source)
  if (!(EXPENSE_SOURCES as readonly string[]).includes(source)) refuse('source', 'required')
  let fundId: unknown = null
  if (source === 'fund') {
    const fund = await fundOfBranch(ctx, branch!.id)
    if (!fund) refuse('source', 'fund')
    fundId = fund!.id
  }
  const bankAccountId = source === 'bank' ? args.bankAccountId : null
  if (source === 'bank' && !(await bankAccountsOf(ctx)).some((row) => row.id === bankAccountId))
    refuse('bankAccountId', 'bank')
  const employeePartnerId = source === 'employee' || source === 'advance' ? args.employeePartnerId : null
  if (employeePartnerId !== null && !(await employeesOf(ctx)).some((row) => row.id === employeePartnerId))
    refuse('employeePartnerId', 'employee')
  const document = text(args.document)
  if (!(EXPENSE_DOCUMENTS as readonly string[]).includes(document)) refuse('document', 'required')
  const noInvoice = document === 'none' ? text(args.noInvoice) : null
  if (document === 'none' && !(NO_INVOICE as readonly string[]).includes(noInvoice!))
    refuse('noInvoice', 'required')
  const invoiced = document === 'einvoice' || document === 'paper'
  const taxId = invoiced && args.taxId ? args.taxId : null
  let vat = 0n
  if (taxId) {
    const tax = (await purchaseTaxesOf(ctx, date)).find((row) => row.id === taxId)
    if (!tax) refuse('taxId', 'tax')
    vat = percentOfMinor(amount, tax!.amount)
  }
  const values = {
    date,
    branchId: branch!.id,
    categoryId: category!.id,
    ref,
    amount: minorText(amount, scale),
    taxId,
    vatAmount: minorText(vat, scale),
    source,
    fundId,
    bankAccountId,
    employeePartnerId,
    document,
    invoiceNumber: invoiced ? text(args.invoiceNumber, 40) || null : null,
    noInvoice,
    sellerName: text(args.sellerName, 120) || null,
    sellerIdNumber: text(args.sellerIdNumber, 20) || null,
    sellerAddress: text(args.sellerAddress) || null,
    sellerTaxCode: text(args.sellerTaxCode, 20) || null,
    note: text(args.note, 2000) || null,
  }
  // The purchase list names who sold; it cannot carry a spend without a name and an ID number.
  if (document === 'none' && noInvoice === 'list02' && !(values.sellerName && values.sellerIdNumber))
    refuse(values.sellerName ? 'sellerIdNumber' : 'sellerName', 'list02Seller')
  return values
}

const SAVED_FIELDS = [
  'date',
  'branchId',
  'categoryId',
  'ref',
  'amount',
  'taxId',
  'source',
  'bankAccountId',
  'employeePartnerId',
  'document',
  'invoiceNumber',
  'noInvoice',
  'sellerName',
  'sellerIdNumber',
  'sellerAddress',
  'sellerTaxCode',
  'note',
]
const signatureOf = (args: Row) =>
  JSON.stringify(SAVED_FIELDS.map((key) => [key, args[key] == null ? null : String(args[key])]))

const owns = (ctx: Ctx, row: Row, rights: Rights) => row.createdBy === ctx.actor || rights.configure

/** Saves a draft; a new id creates one. A retried create with the same values returns the first. */
async function saveDraft(tx: Ctx, args: Row, rights: Rights): Promise<Row> {
  if (!rights.operate) refuse('id', 'forbidden')
  const values = await draftValues(tx, args)
  const signature = signatureOf(args)
  const existing = (await ours(tx, 'expense.Expense', { id: args.id }))[0]
  if (existing) {
    if (!inScope(tx, existing.branchId)) refuse('id', 'missing')
    if (Number(args.expectedRevision ?? 0) === 0) {
      // A create sent twice: the first write wins and the retry reads it back.
      if (existing.signature === signature && existing.createdBy === tx.actor)
        return { ...existing, duplicate: true }
      refuse('id', 'reused')
    }
    if (Number(existing.revision) !== Number(args.expectedRevision)) refuse('expectedRevision', 'changed')
    if (existing.state !== 'draft') refuse('state', 'state')
    if (!owns(tx, existing, rights)) refuse('id', 'owner')
    const revision = Number(existing.revision) + 1
    await tx.db.update('expense.Expense', { id: existing.id }, { ...values, signature, revision })
    return { ...existing, ...values, signature, revision }
  }
  if (Number(args.expectedRevision ?? 0) !== 0) refuse('expectedRevision', 'changed')
  const sequence = await sequenceOf(tx, values.date.slice(0, 4))
  const last = Number(sequence.last) + 1
  await tx.db.update('expense.Sequence', { id: sequence.id }, { last })
  const row = {
    id: args.id,
    name: `CP/${values.date.slice(0, 4)}/${String(last).padStart(4, '0')}`,
    ...values,
    state: 'draft',
    createdBy: tx.actor ?? 'unknown',
    createdAt: now(),
    signature,
    revision: 1,
  }
  await tx.db.insert('expense.Expense', row)
  return row
}

const result = (row: Row, extra: Row = {}) => ({
  ok: true,
  id: row.id,
  name: row.name,
  state: row.state,
  revision: row.revision,
  ...extra,
})

export function saveExpenseHandler(ctx: Ctx, args: Row) {
  return expenseCommand(ctx, async (tx) => {
    const row = await saveDraft(tx, args, await rightsOf(tx))
    return result(row, row.duplicate ? { duplicate: true } : {})
  })
}

/** Saves and sends for approval. There is no threshold that approves by itself (#1850 is deferred). */
export function submitExpenseHandler(ctx: Ctx, args: Row) {
  return expenseCommand(ctx, async (tx) => {
    const rights = await rightsOf(tx)
    const current = (await ours(tx, 'expense.Expense', { id: args.id }))[0]
    if (
      current?.state === 'submitted' &&
      current.submittedBy === tx.actor &&
      current.signature === signatureOf(args)
    )
      return result(current, { duplicate: true })
    const row = await saveDraft(tx, args, rights)
    if (row.state !== 'draft') refuse('state', 'state')
    const revision = Number(row.revision) + 1
    const change = { state: 'submitted', submittedBy: tx.actor ?? 'unknown', submittedAt: now(), revision }
    await tx.db.update('expense.Expense', { id: row.id }, change)
    return result({ ...row, ...change })
  })
}

/** Moves a spend on, once: the same command retried after it landed returns what it did. */
function transition(
  from: string[],
  to: string,
  check: (tx: Ctx, row: Row, rights: Rights) => void,
  extra: (tx: Ctx, args: Row) => Row = () => ({}),
) {
  return (ctx: Ctx, args: Row) =>
    expenseCommand(ctx, async (tx) => {
      const rights = await rightsOf(tx)
      const row = await expenseOf(tx, args.id)
      if (row.state === to && Number(row.revision) === Number(args.expectedRevision) + 1)
        return result(row, { duplicate: true })
      if (Number(row.revision) !== Number(args.expectedRevision)) refuse('expectedRevision', 'changed')
      if (!from.includes(String(row.state))) refuse('state', 'state')
      check(tx, row, rights)
      const change = { state: to, revision: Number(row.revision) + 1, ...extra(tx, args) }
      await tx.db.update('expense.Expense', { id: row.id }, change)
      return result({ ...row, ...change })
    })
}
const reasonOf = (args: Row) => {
  const reason = text(args.reason, 500)
  if (!reason) refuse('reason', 'reason')
  return reason
}

export const approveExpenseHandler = transition(
  ['submitted'],
  'approved',
  (tx, row, rights) => {
    if (!rights.approve) refuse('id', 'forbidden')
    // Four eyes: who asked for the money does not approve it.
    if (row.createdBy === tx.actor || row.submittedBy === tx.actor) refuse('id', 'selfApproval')
  },
  (tx) => ({ approvedBy: tx.actor ?? 'unknown', approvedAt: now() }),
)
export const refuseExpenseHandler = transition(
  ['submitted', 'approved'],
  'refused',
  (tx, row, rights) => {
    if (row.state === 'submitted' && !rights.approve) refuse('id', 'forbidden')
    if (row.state === 'approved' && !rights.post && !rights.approve) refuse('id', 'forbidden')
    if (row.state === 'submitted' && row.createdBy === tx.actor) refuse('id', 'selfApproval')
  },
  (tx, args) => ({ reason: reasonOf(args), resolvedBy: tx.actor ?? 'unknown' }),
)
export const cancelExpenseHandler = transition(
  ['draft', 'submitted'],
  'cancel',
  (tx, row, rights) => {
    if (!rights.operate || !owns(tx, row, rights)) refuse('id', 'owner')
  },
  (tx, args) => ({ reason: reasonOf(args), resolvedBy: tx.actor ?? 'unknown' }),
)

/** The lines posting writes: the cost and its VAT debited, the source of the money credited. */
export async function expenseLines(ctx: Ctx, row: Row) {
  const { scale } = await ledgerOf(ctx)
  const category = (await ours(ctx, 'expense.Category', { id: row.categoryId }))[0]
  const tax = row.taxId ? (await ours(ctx, 'account.Tax', { id: row.taxId }))[0] : undefined
  const settings = await settingsOf(ctx)
  const amount = moneyMinor(row.amount, scale),
    vat = moneyMinor(row.vatAmount ?? 0, scale)
  let journalId: unknown = null,
    credit: unknown = null
  if (row.source === 'fund') {
    const fund = (await ours(ctx, 'sale.BranchFund', { id: row.fundId }))[0]
    const journal = fund && (await ours(ctx, 'account.Journal', { id: fund.journalId }))[0]
    journalId = fund?.journalId ?? null
    credit = journal?.defaultAccountId ?? null
  } else if (row.source === 'bank') {
    const bank = (await ours(ctx, 'account.BankAccount', { id: row.bankAccountId }))[0]
    journalId = bank?.journalId ?? null
    credit = bank?.liquidityAccountId ?? null
  } else {
    journalId = settings.journalId ?? null
    credit = (row.source === 'employee' ? settings.payableAccountId : settings.advanceAccountId) ?? null
  }
  const partner = row.source === 'employee' || row.source === 'advance' ? row.employeePartnerId : null
  return {
    journalId,
    total: amount + vat,
    lines: [
      { accountId: category?.accountId ?? null, debit: amount, credit: 0n },
      ...(vat > 0n ? [{ accountId: tax?.accountId ?? null, debit: vat, credit: 0n }] : []),
      { accountId: credit, debit: 0n, credit: amount + vat, partnerId: partner },
    ],
  }
}

export const postExpenseHandler = (ctx: Ctx, args: Row) =>
  expenseCommand(ctx, async (tx) => {
    const rights = await rightsOf(tx)
    if (!rights.post) refuse('id', 'forbidden')
    await fundGate(tx)
    const row = await expenseOf(tx, args.id)
    // A post that landed and is sent again finds its entry and returns it; it never writes a second.
    if (row.state === 'posted' && Number(row.revision) === Number(args.expectedRevision) + 1)
      return result(row, { moveId: row.moveId, duplicate: true })
    if (Number(row.revision) !== Number(args.expectedRevision)) refuse('expectedRevision', 'changed')
    if (row.state !== 'approved') refuse('state', 'state')
    const { scale } = await ledgerOf(tx)
    const plan = await expenseLines(tx, row)
    if (!plan.journalId || plan.lines.some((line) => !line.accountId)) refuse('source', 'configuration')
    if (row.source === 'fund') {
      const fund = (await ours(tx, 'sale.BranchFund', { id: row.fundId }))[0]
      if (!fund || fund.active === false) refuse('source', 'fund')
      if (plan.total > moneyMinor((await branchFundBalance(tx, fund!)).balance, scale))
        refuse('amount', 'fundBalance')
    }
    const [cost, ...rest] = plan.lines
    const credit = rest[rest.length - 1]!
    const vat = rest.length > 1 ? rest[0] : undefined
    const moveId = `expense:${String(row.id)}`
    await postCollectionEntry(
      tx,
      {
        id: moveId,
        journalId: plan.journalId,
        date: String(row.date),
        ref: `${row.name} · ${row.ref}`,
        sourceModule: 'expense',
      },
      [
        {
          amount: cost!.debit,
          debit: cost!.accountId,
          credit: credit.accountId,
          creditPartner: credit.partnerId,
        },
        ...(vat
          ? [
              {
                amount: vat.debit,
                debit: vat.accountId,
                credit: credit.accountId,
                creditPartner: credit.partnerId,
              },
            ]
          : []),
      ],
    )
    const change = {
      state: 'posted',
      moveId,
      postedBy: tx.actor ?? 'unknown',
      postedAt: now(),
      revision: Number(row.revision) + 1,
    }
    await tx.db.update('expense.Expense', { id: row.id }, change)
    return result({ ...row, ...change }, { moveId })
  })

/** The invoice that was to come came, or will not. The posted cost stays as booked. */
export const resolveDocumentHandler = (ctx: Ctx, args: Row) =>
  expenseCommand(ctx, async (tx) => {
    const rights = await rightsOf(tx)
    if (!rights.post) refuse('id', 'forbidden')
    const row = await expenseOf(tx, args.id)
    if (Number(row.revision) !== Number(args.expectedRevision)) {
      if (row.document === args.document && Number(row.revision) === Number(args.expectedRevision) + 1)
        return result(row, { duplicate: true })
      refuse('expectedRevision', 'changed')
    }
    if (row.state !== 'posted' || row.document !== 'awaiting') refuse('state', 'state')
    const document = text(args.document)
    if (!['einvoice', 'paper', 'none'].includes(document)) refuse('document', 'required')
    const noInvoice = document === 'none' ? text(args.noInvoice) : null
    if (document === 'none' && !(NO_INVOICE as readonly string[]).includes(noInvoice!))
      refuse('noInvoice', 'required')
    const invoiceNumber = document === 'none' ? null : text(args.invoiceNumber, 40)
    if (document !== 'none' && !invoiceNumber) refuse('invoiceNumber', 'required')
    const sellerName = text(args.sellerName ?? row.sellerName, 120) || null
    const sellerIdNumber = text(args.sellerIdNumber ?? row.sellerIdNumber, 20) || null
    if (noInvoice === 'list02' && !(sellerName && sellerIdNumber))
      refuse(sellerName ? 'sellerIdNumber' : 'sellerName', 'list02Seller')
    const change = {
      document,
      noInvoice,
      invoiceNumber,
      sellerName,
      sellerIdNumber,
      resolvedBy: tx.actor ?? 'unknown',
      revision: Number(row.revision) + 1,
    }
    await tx.db.update('expense.Expense', { id: row.id }, change)
    return result({ ...row, ...change })
  })

/** Settings and categories are saved together: a category without its account cannot post. */
export const saveSettingsHandler = (ctx: Ctx, args: Row) =>
  expenseCommand(ctx, async (tx) => {
    const settings = await settingsOf(tx)
    if (Number(settings.revision) !== Number(args.expectedRevision)) refuse('expectedRevision', 'changed')
    const account = async (field: string) => {
      const id = args[field] || null
      if (!id) return null
      const row = (await ours(tx, 'account.Account', { id }))[0]
      if (!row || row.active === false) refuse(field, 'account')
      return id
    }
    const journalId = args.journalId || null
    if (journalId) {
      const journal = (await ours(tx, 'account.Journal', { id: journalId }))[0]
      if (!journal || journal.active === false || journal.type !== 'general') refuse('journalId', 'journal')
    }
    const values = {
      journalId,
      payableAccountId: await account('payableAccountId'),
      advanceAccountId: await account('advanceAccountId'),
    }
    const categories = Array.isArray(args.categories) ? (args.categories as Row[]) : []
    const keys = new Set<string>()
    const existing = new Map(
      (await ours(tx, 'expense.Category')).map((row) => [String(row.id), row] as const),
    )
    for (const [index, item] of categories.entries()) {
      const name = text(item.name, 120)
      if (!name) refuse(`categories.${index}.name`, 'required')
      const key = nameKey(name)
      if (keys.has(key)) refuse(`categories.${index}.name`, 'categoryName')
      keys.add(key)
      const accountRow = (await ours(tx, 'account.Account', { id: item.accountId }))[0]
      if (!accountRow || accountRow.active === false) refuse(`categories.${index}.accountId`, 'account')
      if (!item.id) refuse(`categories.${index}.id`, 'required')
      const old = existing.get(String(item.id))
      const row = {
        name,
        nameKey: key,
        accountId: accountRow!.id,
        sequence: index + 1,
        active: item.active !== false,
      }
      if (old) await tx.db.update('expense.Category', { id: old.id }, row)
      else if ((await tx.db.select('expense.Category', { id: item.id })).length)
        refuse(`categories.${index}.id`, 'reused')
      else await tx.db.insert('expense.Category', { id: item.id, ...row })
    }
    // A category is never deleted: spends point at it. One left out of the list is archived.
    for (const old of existing.values())
      if (!categories.some((item) => String(item.id) === String(old.id)) && old.active !== false)
        await tx.db.update('expense.Category', { id: old.id }, { active: false })
    const revision = Number(settings.revision) + 1
    if (Number(settings.revision) === 0)
      await tx.db.insert('expense.Settings', { id: settings.id, ...values, revision })
    else await tx.db.update('expense.Settings', { id: settings.id }, { ...values, revision })
    return { ok: true, id: settings.id, revision }
  })

/**
 * A category made from the expense form's picker (#T-33): the typed name with the account it
 * posts to, so a company with no category yet can still record its first spend. It keeps the
 * rules of `saveSettings` (name up to 120, an active account of the company) and is idempotent
 * by name within the company: a name already in use answers with that category instead of a
 * second one. An archived name is refused, because restoring it is a settings decision. Every
 * change to a category that exists, the picker's Edit included, stays on the settings screen; a
 * retry with the id and name of a category already made answers with it.
 * The settings revision moves, so a settings draft read before cannot archive the new category.
 */
export const createCategoryHandler = (ctx: Ctx, args: Row): Promise<Row> =>
  ctx.tx(async (tx) => {
    const gate = companyKey(tx, 'expense')
    await tx.db.insertIfAbsent('expense.Sequence', { id: gate, last: 0, revision: 0 })
    await tx.db.update('expense.Sequence', { id: gate }, { revision: 0 })
    const name = text(args.name, 120).replace(/\s+/g, ' ')
    if (!name) refuse('name', 'required')
    const key = nameKey(name)
    // A retry of a create that already committed answers with that category. The same id under
    // another name is an edit, which belongs to the settings screen.
    if ((await tx.db.select('expense.Category', { id: args.id })).length) {
      const mine = (await ours(tx, 'expense.Category', { id: args.id }))[0]
      if (mine && mine.nameKey === key && mine.active !== false)
        return { id: mine.id, name: mine.name, created: false }
      refuse('id', 'categoryOnSettings')
    }
    const existing = await ours(tx, 'expense.Category')
    const same = existing.find((row) => row.nameKey === key)
    if (same?.active === false) refuse('name', 'categoryArchived')
    if (same) return { id: same.id, name: same.name, created: false }
    const account = (await ours(tx, 'account.Account', { id: args.accountId }))[0]
    if (!account || account.active === false) refuse('accountId', 'account')
    const sequence = existing.reduce((top, row) => Math.max(top, Number(row.sequence) || 0), 0) + 1
    await tx.db.insert('expense.Category', {
      id: args.id,
      name,
      nameKey: key,
      accountId: account!.id,
      sequence,
      active: true,
    })
    const settings = await settingsOf(tx)
    const revision = Number(settings.revision) + 1
    if (Number(settings.revision) === 0) await tx.db.insert('expense.Settings', { ...settings, revision })
    else await tx.db.update('expense.Settings', { id: settings.id }, { revision })
    return { id: args.id, name, created: true }
  })

/** What the page warns about: the same spend twice, and cash to one seller over the day's limit. */
export async function expenseWarnings(ctx: Ctx, row: Row): Promise<Row[]> {
  if (row.state === 'cancel' || row.state === 'refused') return []
  const { scale } = await ledgerOf(ctx)
  const others = (await ours(ctx, 'expense.Expense', { date: row.date })).filter(
    (value) => value.id !== row.id && value.state !== 'cancel' && value.state !== 'refused',
  )
  const warnings: Row[] = []
  // A twin is named, so it is only looked for where the reader may open it; another branch's
  // spend does not exist for them. The cash limit below stays company-wide and names no spend.
  const twin = others.find(
    (value) =>
      inScope(ctx, value.branchId) &&
      moneyMinor(value.amount, scale) === moneyMinor(row.amount, scale) &&
      (value.branchId === row.branchId ||
        (row.sellerName && nameKey(value.sellerName) === nameKey(row.sellerName))),
  )
  if (twin) warnings.push({ code: 'duplicate', params: { name: twin.name } })
  const cash = (value: Row) => value.source !== 'bank'
  if (cash(row) && row.sellerName) {
    const day = [row, ...others.filter(cash)]
      .filter((value) => nameKey(value.sellerName) === nameKey(row.sellerName))
      .reduce(
        (sum, value) => sum + moneyMinor(value.amount, scale) + moneyMinor(value.vatAmount ?? 0, scale),
        0n,
      )
    if (day >= NON_CASH_LIMIT * 10n ** BigInt(scale))
      warnings.push({ code: 'cashLimit', params: { seller: row.sellerName } })
  }
  return warnings
}

/** The commands a reader may run on a spend now, mirroring the server's own checks. */
export function commandsFor(ctx: Ctx, row: Row | null, rights: Rights): string[] {
  if (!row) return rights.operate ? ['saveExpense', 'submitExpense'] : []
  const own = owns(ctx, row, rights)
  if (row.state === 'draft')
    return rights.operate && own ? ['saveExpense', 'submitExpense', 'cancelExpense'] : []
  if (row.state === 'submitted')
    return [
      ...(rights.approve && row.createdBy !== ctx.actor && row.submittedBy !== ctx.actor
        ? ['approveExpense', 'refuseExpense']
        : []),
      ...(rights.operate && own ? ['cancelExpense'] : []),
    ]
  if (row.state === 'approved')
    return [
      ...(rights.post ? ['postExpense'] : []),
      ...(rights.post || rights.approve ? ['refuseExpense'] : []),
    ]
  if (row.state === 'posted' && row.document === 'awaiting' && rights.post) return ['resolveDocument']
  return []
}
