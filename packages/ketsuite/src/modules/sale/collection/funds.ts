import { saveCollectionBankReconciliation } from './bank.ts'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { cashReceivableFunctions } from '../../account/cash-receivables.ts'
import { ledgerOf } from '../../account/ledger.ts'
import { minorText, moneyMinor } from '../../account/money.ts'
import { companyCivilDate } from '../../company/civil-date.ts'
import { collectionAmount, collectionDay, collectionSignature, fundOf } from './collections.ts'
import { collectionCommand, postCollectionEntry, refuseCollection as fail } from './ledger.ts'
import { ours } from '../shared/scope.ts'

export async function branchFundBalance(ctx: Ctx, fund: Row) {
  const { scale } = await ledgerOf(ctx),
    journal = (await ours(ctx, 'account.Journal', { id: fund.journalId }))[0]!
  const posted = new Set((await ours(ctx, 'account.Move', { state: 'posted' })).map((row) => row.id))
  const balance = (await ours(ctx, 'account.MoveLine', { accountId: journal.defaultAccountId }))
    .filter((row) => posted.has(row.moveId))
    .reduce((total, row) => total + moneyMinor(row.balance, scale), 0n)
  return {
    balance: minorText(balance, scale),
    overLimit: moneyMinor(fund.cashLimit, scale) > 0n && balance > moneyMinor(fund.cashLimit, scale),
  }
}

export async function transferBranchFundHandler(ctx: Ctx, args: Row) {
  return collectionCommand(ctx, async (tx) => {
    const fund = await fundOf(tx, args.fundId),
      signature = collectionSignature(args)
    const old = (await ours(tx, 'sale.FundTransfer', { id: args.id }))[0]
    if (old) {
      if (old.signature !== signature) fail('id', 'reused')
      return { ok: true, id: old.id, duplicate: true }
    }
    const bank = (await ours(tx, 'account.BankAccount', { id: args.bankAccountId }))[0]
    const journal = (await ours(tx, 'account.Journal', { id: bank?.journalId }))[0]
    if (
      !bank ||
      bank.active === false ||
      bank.currency !== (await ledgerOf(tx)).currency ||
      journal?.type !== 'bank' ||
      journal.active === false
    )
      fail('bankAccountId', 'bank')
    const { scale } = await ledgerOf(tx),
      amount = collectionAmount(args.amount, scale)
    if (amount > moneyMinor((await branchFundBalance(tx, fund)).balance, scale)) fail('amount', 'exceeds')
    const cash = (await ours(tx, 'account.Journal', { id: fund.journalId }))[0]!
    const date = await collectionDay(tx, args.date),
      moveId = `${String(args.id)}:transit`
    await postCollectionEntry(tx, { id: moveId, journalId: fund.journalId, date, ref: String(args.id) }, [
      { amount, debit: fund.transitAccountId, credit: cash.defaultAccountId },
    ])
    await tx.db.insert('sale.FundTransfer', {
      id: args.id,
      fundId: fund.id,
      bankAccountId: bank.id,
      amount: minorText(amount, scale),
      date,
      state: 'transit',
      moveId,
      signature,
    })
    return { ok: true, id: args.id, moveId }
  })
}

export async function confirmBranchFundTransferHandler(ctx: Ctx, args: Row) {
  return collectionCommand(ctx, async (tx) => {
    const row = (await ours(tx, 'sale.FundTransfer', { id: args.id }))[0]
    if (!row) fail('id', 'missing')
    const fund = await fundOf(tx, row!.fundId)
    if (row!.state === 'received') {
      if (row!.transactionId !== args.transactionId) fail('transactionId', 'reused')
      return { ok: true, id: row!.id, duplicate: true }
    }
    const transaction = (await ours(tx, 'account.BankTransaction', { id: args.transactionId }))[0]
    if (
      !transaction ||
      transaction.bankAccountId !== row!.bankAccountId ||
      transaction.providerState !== 'posted' ||
      transaction.direction !== 'inbound' ||
      transaction.moveId ||
      (await ours(tx, 'account.BankReconciliation', { transactionId: args.transactionId })).some(
        (match) => match.state !== 'reversed',
      )
    )
      fail('transactionId', 'bankTransaction')
    const { scale } = await ledgerOf(tx)
    if (moneyMinor(row!.amount, scale) !== moneyMinor(transaction!.amount, scale)) fail('amount', 'bankTotal')
    const bank = (await ours(tx, 'account.BankAccount', { id: row!.bankAccountId }))[0]!,
      moveId = `${String(row!.id)}:bank`
    await postCollectionEntry(
      tx,
      { id: moveId, journalId: bank.journalId, date: String(transaction!.bookingDate), ref: String(row!.id) },
      [
        {
          amount: moneyMinor(row!.amount, scale),
          debit: bank.liquidityAccountId,
          credit: fund.transitAccountId,
        },
      ],
    )
    await saveCollectionBankReconciliation(tx, {
      id: `${String(row!.id)}:match`,
      transactionId: transaction!.id,
      state: 'posted',
      accountingDate: transaction!.bookingDate,
      allocations: [{ transferId: row!.id, amount: row!.amount }],
      writeOffAmount: '0',
      moveId,
      actorId: tx.actor ?? null,
      before: {},
      after: {},
      createdAt: new Date().toISOString(),
    })
    await tx.db.update(
      'account.BankTransaction',
      { id: transaction!.id },
      {
        reconcileState: 'reconciled',
        moveId,
        revision: Number(transaction!.revision) + 1,
        updatedAt: new Date().toISOString(),
      },
    )
    await tx.db.update(
      'sale.FundTransfer',
      { id: row!.id },
      { state: 'received', confirmedMoveId: moveId, transactionId: transaction!.id },
    )
    return { ok: true, id: row!.id, moveId }
  })
}

/** A company gate makes the physical count, comparison and optional small adjustment atomic. */
export async function countBranchFundHandler(ctx: Ctx, args: Row): Promise<Row> {
  return collectionCommand(ctx, async (tx) => {
    const fund = await fundOf(tx, args.fundId),
      date = await collectionDay(tx, args.date)
    if (date !== (await companyCivilDate(tx))) fail('date', 'date')
    const existing = (await ours(tx, 'account.CashCount', { id: args.id }))[0]
    if (existing) {
      if (
        existing.bankAccountId !== `${String(fund.id)}:cash` ||
        String(existing.actualBalance) !== String(args.actualBalance)
      )
        fail('id', 'reused')
      return { ok: true, ...existing, duplicate: true }
    }
    const result = (await cashReceivableFunctions.createCashCount!.handler(tx, {
      id: args.id,
      bankAccountId: `${String(fund.id)}:cash`,
      actualBalance: args.actualBalance,
      countedAt: `${date}T12:00:00.000Z`,
      countedBy: tx.actor ?? 'unknown',
    })) as Row
    if (result.ok !== true) return result
    const { scale } = await ledgerOf(tx),
      difference = moneyMinor(result.difference, scale)
    if (
      difference !== 0n &&
      fund.differenceAccountId &&
      (difference < 0n ? -difference : difference) <= moneyMinor(fund.differenceLimit, scale)
    )
      return postFundCountDifference(tx, fund, result, fund.differenceAccountId, 'automatic')
    return result
  })
}
async function postFundCountDifference(
  ctx: Ctx,
  fund: Row,
  count: Row,
  accountId: unknown,
  approval: string,
) {
  if (count.moveId) return { ok: true, id: count.id, moveId: count.moveId, duplicate: true }
  const { scale } = await ledgerOf(ctx),
    difference = moneyMinor(count.difference, scale)
  if (
    moneyMinor((await branchFundBalance(ctx, fund)).balance, scale) !== moneyMinor(count.bookBalance, scale)
  )
    fail('id', 'changed')
  if (!difference) return { ok: true, id: count.id, state: 'balanced' }
  const journal = (await ours(ctx, 'account.Journal', { id: fund.journalId }))[0]!
  if (accountId === journal.defaultAccountId) fail('differenceAccountId', 'configuration')
  const moveId = await postCollectionEntry(
    ctx,
    {
      id: `${String(count.id)}:difference`,
      journalId: fund.journalId,
      date: String(count.accountingDate),
      ref: String(count.id),
    },
    [
      {
        amount: difference < 0n ? -difference : difference,
        debit: difference > 0n ? journal.defaultAccountId : accountId,
        credit: difference > 0n ? accountId : journal.defaultAccountId,
      },
    ],
  )
  await ctx.db.update(
    'account.CashCount',
    { id: count.id },
    {
      state: 'approved',
      differenceAccountId: accountId,
      moveId,
      approvedBy:
        approval === 'automatic' ? `automatic:${String(ctx.actor ?? '')}` : (ctx.actor ?? 'unknown'),
      approvedAt: new Date().toISOString(),
    },
  )
  return { ok: true, id: count.id, moveId, state: 'approved', posted: true, approval }
}
export async function approveBranchFundCountHandler(ctx: Ctx, args: Row): Promise<Row> {
  return collectionCommand(ctx, async (tx) => {
    const fund = await fundOf(tx, args.fundId)
    const count = (
      await ours(tx, 'account.CashCount', { id: args.id, bankAccountId: `${String(fund.id)}:cash` })
    )[0]
    if (!count) fail('id', 'missing')
    if (String(count!.accountingDate) !== (await companyCivilDate(tx))) fail('date', 'date')
    return postFundCountDifference(tx, fund, count!, args.differenceAccountId, 'manual')
  })
}
