import { cashReceivableFunctions } from '../../account/cash-receivables.ts'
import {
  approveBranchFundCountHandler,
  branchFundBalance,
  confirmBranchFundTransferHandler,
  countBranchFundHandler,
  transferBranchFundHandler,
} from './funds.ts'
import { defineFn, type Ctx, type FnSpec, type Row } from '@ketvietlab/ketjs'
import { collectionCommand, refuseCollection, COLLECTION_LEDGER_EFFECTS } from './ledger.ts'
import {
  reverseCollectionBankMatchHandler,
  closeCollectionDeclarationHandler,
  rejectCollectionHandler,
  collectionOf,
  canUseFund,
  collectOrderPaymentHandler,
  collectionTotals,
  decideCollectionHandinHandler,
  matchCollectionsHandler,
  saveBranchFundHandler,
  saveCollectionPolicyHandler,
  submitCollectionHandinHandler,
  withdrawCollectionHandler,
} from './collections.ts'
import { ledgerOf } from '../../account/ledger.ts'
import { moneyMinor, minorText } from '../../account/money.ts'
import { companyCivilDate } from '../../company/civil-date.ts'
import { ours } from '../shared/scope.ts'

export const COLLECTION_READ_EFFECTS = [
  'read:sale.CollectionPolicy',
  'read:sale.BranchFund',
  'read:sale.Collection',
  'read:sale.CollectionHandin',
  'read:sale.CollectionBankMatch',
  'read:sale.FundTransfer',
  'read:sale.Order',
  'read:sale.OrderDeposit',
  'read:account.Payment',
  'read:account.BankAccount',
  'read:account.BankTransaction',
  'read:account.BankReconciliation',
  'read:company.Company',
  'read:company.Branch',
  'read:account.Account',
  'read:account.Journal',
  'read:partner.Partner',
  'read:account.Move',
  'read:account.MoveLine',
  'read:account.CashCount',
  'read:stock.ShipmentHandover',
  'read:stock.Shipment',
  'read:stock.Carrier',
  'read:user.User',
  'read:user.Membership',
]
export const COLLECTION_EFFECTS = [
  ...new Set([
    ...COLLECTION_READ_EFFECTS,
    ...COLLECTION_LEDGER_EFFECTS,
    'write:stock.Shipment',
    'write:sale.CollectionPolicy',
    'write:sale.BranchFund',
    'write:sale.Collection',
    'write:sale.CollectionHandin',
    'write:sale.CollectionBankMatch',
    'write:account.BankAccount',
    'write:sale.FundTransfer',
    'write:account.Payment',
    'write:account.BankTransaction',
    'write:account.BankReconciliation',
  ]),
]

export async function getCollectionWorkspaceHandler(ctx: Ctx, args: Row) {
  const funds = (await ours(ctx, 'sale.BranchFund')).filter((row) => canUseFund(ctx, row))
  const allowed = new Set(funds.map((row) => row.id))
  const fundId = args.fundId || null
  const visible = (row: Row) => allowed.has(row.fundId) && (!fundId || row.fundId === fundId)
  const collections = (await ours(ctx, 'sale.Collection')).filter(visible)
  const filtered = collections
    .filter(
      (row) => (!args.orderId || row.orderId === args.orderId) && (!args.state || row.state === args.state),
    )
    .sort(
      (a, b) =>
        String(b.createdAt).localeCompare(String(a.createdAt)) || String(a.id).localeCompare(String(b.id)),
    )
  const pageSize = 50,
    pages = Math.max(1, Math.ceil(filtered.length / pageSize)),
    page = Math.min(pages, Math.max(1, Number(args.page) || 1))
  const order = args.orderId ? (await ours(ctx, 'sale.Order', { id: args.orderId }))[0] : null
  const fundViews = await Promise.all(
    funds.map(async (fund) => ({ ...fund, ...(await branchFundBalance(ctx, fund)) })),
  )
  const journals = await ours(ctx, 'account.Journal')
  const banks = (await ours(ctx, 'account.BankAccount')).filter(
    (row) =>
      row.active !== false &&
      journals.some((journal) => journal.id === row.journalId && journal.type === 'bank'),
  )
  const partners = await ctx.db.select('partner.Partner')
  const names = new Map(partners.map((row) => [row.id, row.name]))
  const orders = new Map((await ours(ctx, 'sale.Order')).map((row) => [row.id, row]))
  const { currency, scale } = await ledgerOf(ctx),
    today = await companyCivilDate(ctx)
  const overdue = collections
    .filter((row) => ['held', 'pending'].includes(String(row.state)) && String(row.date) < today)
    .map((row) => ({
      ...row,
      orderName: orders.get(row.orderId)?.name ?? row.orderId,
      custodianName: names.get(row.custodianId) ?? '',
      ageDays: Math.floor((Date.parse(today) - Date.parse(String(row.date))) / 86400000),
    }))
  const transactions = (await ours(ctx, 'account.BankTransaction'))
    .filter((row) => row.providerState === 'posted' && row.direction === 'inbound' && !row.moveId)
    .map((transaction) => {
      const suggestions = collections
        .filter((row) => row.state === 'pending' && row.bankAccountId === transaction.bankAccountId)
        .map((row) => {
          const order = orders.get(row.orderId),
            content = String(transaction.reference ?? '').toLowerCase(),
            reference = String(row.reference ?? order?.name ?? '').toLowerCase()
          const amountMatch =
            moneyMinor(transaction.amount, scale) ===
            moneyMinor(row.amount, scale) - moneyMinor(row.confirmedAmount, scale)
          const days =
            Math.abs(Date.parse(String(transaction.bookingDate)) - Date.parse(String(row.date))) / 86400000
          const score =
            (reference && content.includes(reference) ? 8 : 0) +
            (transaction.partnerId && transaction.partnerId === order?.partnerId ? 4 : 0) +
            (amountMatch ? 2 : 0) +
            (days <= 2 ? 1 : 0)
          return {
            collectionId: row.id,
            orderName: order?.name ?? row.orderId,
            amount: minorText(moneyMinor(row.amount, scale) - moneyMinor(row.confirmedAmount, scale), scale),
            score,
          }
        })
        .filter((row) => row.score >= 2)
        .sort((a, b) => b.score - a.score)
        .slice(0, 5)
      return { ...transaction, suggestions }
    })
  return {
    ok: true,
    currency,
    overdue,
    transactions,
    funds: fundViews,
    rows: filtered.slice((page - 1) * pageSize, page * pageSize).map((row) => ({
      ...row,
      custodianName: names.get(row.custodianId) ?? '',
      orderName: orders.get(row.orderId)?.name ?? row.orderId,
    })),
    total: filtered.length,
    page,
    pages,
    bankMatches: (await ours(ctx, 'account.BankReconciliation', { state: 'posted' })).filter((row) =>
      (row.allocations as Row[]).some((item) =>
        collections.some((collection) => collection.id === item.collectionId),
      ),
    ),
    handins: (await ours(ctx, 'sale.CollectionHandin')).filter(visible),
    banks,
    transfers: (await ours(ctx, 'sale.FundTransfer')).filter(visible),
    counts: (await ours(ctx, 'account.CashCount')).filter((row) =>
      funds.some((fund) => row.bankAccountId === `${String(fund.id)}:cash`),
    ),
    handovers: (await ours(ctx, 'stock.ShipmentHandover')).filter((row) =>
      (row.shipments as Row[]).every((shipment) => allowed.has(shipment.fundId)),
    ),
    advances: (await ours(ctx, 'stock.Shipment')).filter(
      (row) =>
        allowed.has(row.collectionFundId) &&
        row.codMode === 'advance' &&
        ['shipping', 'failed'].includes(String(row.state)),
    ),
    ...(order ? { order, totals: await collectionTotals(ctx, order) } : {}),
  }
}
const write = (input: Record<string, string>, handler: (ctx: Ctx, args: Row) => Promise<Row>) =>
  defineFn({ input, effects: COLLECTION_EFFECTS, idempotent: true, handler })
// Only a receipt for an order links money to it; the other collection commands leave orders alone.
const RECEIPT_EFFECTS = ['write:sale.OrderDeposit']
const receiptWrite = (input: Record<string, string>, handler: (ctx: Ctx, args: Row) => Promise<Row>) =>
  defineFn({ input, effects: [...COLLECTION_EFFECTS, ...RECEIPT_EFFECTS], idempotent: true, handler })
export async function getCollectionChoicesHandler(ctx: Ctx) {
  const workspace = await getCollectionWorkspaceHandler(ctx, {})
  const members = new Set(
    (await ctx.db.select('user.Membership', { companyId: ctx.scope.company })).map((row) => row.userId),
  )
  const users = (await ctx.db.select('user.User')).filter(
    (row) => row.active !== false && row.partnerId && members.has(row.id),
  )
  const funds = workspace.funds as Row[],
    ids = new Set(funds.map((row) => row.id))
  return {
    ...workspace,
    policy: (await ours(ctx, 'sale.CollectionPolicy'))[0] ?? { codMode: 'carrier', revision: 0 },
    carriers: await ours(ctx, 'stock.Carrier'),
    shipments: (await ours(ctx, 'stock.Shipment')).filter(
      (row) =>
        ['draft', 'booked', 'shipping'].includes(String(row.state)) &&
        (!row.collectionFundId || ids.has(row.collectionFundId)),
    ),
    branches: (await ctx.db.select('company.Branch', { companyId: ctx.scope.company })).filter(
      (row) => row.active !== false && canUseFund(ctx, { branchId: row.id }),
    ),
    orders: (await ours(ctx, 'sale.Order'))
      .filter((row) => ['sent', 'sale'].includes(String(row.state)))
      .map((row) => ({ id: row.id, name: row.name })),
    custodians: users.map((row) => ({ id: row.partnerId, name: row.name })),
    journals: (await ours(ctx, 'account.Journal')).filter(
      (row) => row.active !== false && row.type === 'cash',
    ),
    accounts: (await ours(ctx, 'account.Account'))
      .filter((row) => row.active !== false)
      .map((row) => ({
        id: row.id,
        name: `${String(row.code)} · ${String(row.name)}`,
        accountType: row.accountType,
      })),
    transactions: (workspace.transactions as Row[]).map((row) => ({
      ...row,
      name: [row.bookingDate, row.amount, row.reference, row.counterparty].filter(Boolean).join(' · '),
    })),
    collections: (await ours(ctx, 'sale.Collection'))
      .filter((row) => ids.has(row.fundId) && ['pending', 'held'].includes(String(row.state)))
      .map((row) => ({ ...row, name: [row.orderId, row.amount, row.reference].filter(Boolean).join(' · ') })),
  }
}
export async function getCollectionHandler(ctx: Ctx, args: Row) {
  const row = (await ours(ctx, 'sale.Collection', { id: args.id }))[0]
  const fund = row ? (await ours(ctx, 'sale.BranchFund', { id: row.fundId }))[0] : null
  return row && fund && canUseFund(ctx, fund) ? row : null
}
export async function attachCollectionProofHandler(ctx: Ctx, args: Row) {
  return collectionCommand(ctx, async (tx) => {
    const row = await collectionOf(tx, args.id)
    const file = (await ours(tx, 'storage.Attachment', { id: args.attachmentId }))[0]
    if (
      !file ||
      file.resModel !== 'sale.Collection' ||
      file.resId !== row.id ||
      file.public === true ||
      !['image/png', 'image/jpeg', 'image/webp', 'application/pdf'].includes(String(file.mimetype))
    )
      refuseCollection('attachmentId', 'proof')
    await tx.db.update(
      'sale.Collection',
      { id: row.id },
      { proof: `/files/${encodeURIComponent(String(file!.id))}`, revision: Number(row.revision) + 1 },
    )
    return { ok: true, id: row.id }
  })
}
export async function collectionPaymentQrHandler() {
  return { ok: true, available: false }
}
export const collectionFunctions: Record<string, FnSpec> = {
  getCollection: defineFn({
    input: { id: 'id' },
    effects: COLLECTION_READ_EFFECTS,
    handler: getCollectionHandler,
  }),
  attachCollectionProof: defineFn({
    input: { id: 'id', attachmentId: 'id' },
    effects: [...COLLECTION_EFFECTS, 'read:storage.Attachment'],
    handler: attachCollectionProofHandler,
  }),
  collectionPaymentQr: defineFn({
    input: { orderId: 'id', bankAccountId: 'id', amount: 'decimal' },
    effects: COLLECTION_READ_EFFECTS,
    handler: collectionPaymentQrHandler,
  }),
  saveCollectionPolicy: write({ codMode: 'text', expectedRevision: 'int?' }, saveCollectionPolicyHandler),
  getCollectionChoices: defineFn({ effects: COLLECTION_READ_EFFECTS, handler: getCollectionChoicesHandler }),
  transferBranchFund: write(
    { id: 'id', fundId: 'id', bankAccountId: 'id', amount: 'decimal', date: 'date?' },
    transferBranchFundHandler,
  ),
  confirmBranchFundTransfer: write({ id: 'id', transactionId: 'id' }, confirmBranchFundTransferHandler),
  countBranchFund: defineFn({
    input: { id: 'id', fundId: 'id', actualBalance: 'decimal', date: 'date?' },
    effects: [
      ...COLLECTION_EFFECTS,
      ...cashReceivableFunctions.createCashCount!.effects!,
      ...cashReceivableFunctions.approveCashCountDifference!.effects!,
    ],
    handler: countBranchFundHandler,
  }),
  approveBranchFundCount: defineFn({
    input: { id: 'id', fundId: 'id', differenceAccountId: 'id' },
    effects: [...COLLECTION_EFFECTS, ...cashReceivableFunctions.approveCashCountDifference!.effects!],
    handler: approveBranchFundCountHandler,
  }),
  getCollectionWorkspace: defineFn({
    input: { orderId: 'id?', fundId: 'id?', state: 'text?', page: 'int?' },
    effects: COLLECTION_READ_EFFECTS,
    handler: getCollectionWorkspaceHandler,
  }),
  saveBranchFund: write(
    {
      branchId: 'id',
      name: 'text?',
      journalId: 'id',
      receivableAccountId: 'id',
      employeeAccountId: 'id',
      advanceAccountId: 'id',
      transitAccountId: 'id',
      differenceAccountId: 'id?',
      cashLimit: 'decimal',
      differenceLimit: 'decimal',
      expectedRevision: 'int?',
    },
    saveBranchFundHandler,
  ),
  collectOrderPayment: receiptWrite(
    {
      id: 'id',
      orderId: 'id',
      fundId: 'id',
      method: 'text',
      amount: 'decimal',
      custodianId: 'id?',
      bankAccountId: 'id?',
      bankShipmentId: 'id?',
      date: 'date?',
      reference: 'text?',
      proof: 'text?',
      memo: 'text?',
    },
    collectOrderPaymentHandler,
  ),
  reverseCollectionBankMatch: write(
    { transactionId: 'id', reason: 'text', date: 'date?' },
    reverseCollectionBankMatchHandler,
  ),
  closeCollectionDeclaration: write(
    { id: 'id', expectedRevision: 'int', reason: 'text' },
    closeCollectionDeclarationHandler,
  ),
  withdrawCollection: write({ id: 'id', expectedRevision: 'int', reason: 'text' }, withdrawCollectionHandler),
  rejectCollection: write({ id: 'id', expectedRevision: 'int', reason: 'text' }, rejectCollectionHandler),
  matchCollections: receiptWrite(
    { id: 'id', transactionId: 'id', allocations: 'json', reason: 'text?' },
    matchCollectionsHandler,
  ),
  submitCollectionHandin: write(
    {
      id: 'id',
      fundId: 'id',
      custodianId: 'id',
      bankAccountId: 'id?',
      amount: 'decimal',
      allocations: 'json',
      date: 'date?',
      reason: 'text?',
    },
    submitCollectionHandinHandler,
  ),
  decideCollectionHandin: write(
    { id: 'id', expectedRevision: 'int', action: 'text', reason: 'text?', transactionId: 'id?' },
    decideCollectionHandinHandler,
  ),
}
