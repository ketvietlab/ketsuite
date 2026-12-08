import type { Ctx, Row } from '@ketvietlab/ketjs'
import { ledgerOf, accountOf } from './ledger.ts'
import { minorText, moneyMinor } from './money.ts'
import { Refusal, today } from './validation.ts'

/** Validates and reconciles one pair on the caller's transaction connection. */
export async function reconcileLinesInTransaction(tx: Ctx, args: Row): Promise<[unknown, unknown]> {
  const { scale } = await ledgerOf(tx)
  const amount = moneyMinor(args.amount, scale)
  if (amount <= 0n) throw new Refusal('reconcileAmountPositive')
  const debit = (await tx.db.select('account.MoveLine', { id: args.debitMoveId }))[0]
  const credit = (await tx.db.select('account.MoveLine', { id: args.creditMoveId }))[0]
  if (!debit || !credit || moneyMinor(debit.balance, scale) <= 0n || moneyMinor(credit.balance, scale) >= 0n)
    throw new Refusal('reconcileSides')
  if (debit.accountId !== credit.accountId) throw new Refusal('reconcileAccountMismatch')
  const [debitMove, creditMove] = await Promise.all([
    tx.db.select('account.Move', { id: debit.moveId }),
    tx.db.select('account.Move', { id: credit.moveId }),
  ])
  if (debitMove[0]?.state !== 'posted' || creditMove[0]?.state !== 'posted')
    throw new Refusal('reconcilePostedOnly')
  const account = await accountOf(tx, debit.accountId)
  if (!account?.reconcile) throw new Refusal('reconcileNotAllowed')
  const debitHeld = moneyMinor(debit.amountResidual, scale)
  const creditHeld = moneyMinor(credit.amountResidual, scale)
  if (amount > debitHeld || amount > creditHeld) throw new Refusal('reconcileAmountExceeds')
  const held = await tx.db.insertIfAbsent('account.PartialReconcile', {
    id: args.id,
    debitMoveId: args.debitMoveId,
    creditMoveId: args.creditMoveId,
    amount: minorText(amount, scale),
    date: args.date ?? today(),
    state: 'active',
    actorId: args.actorId ?? null,
    reason: args.reason ?? null,
    reversedAt: null,
    reversedBy: null,
    reversalReason: null,
  })
  if (!('dryRun' in held) && !held.inserted) return [debit.moveId, credit.moveId]
  const debitResidual = debitHeld - amount
  const creditResidual = creditHeld - amount
  const debitWrite = await tx.db.compareAndSet(
    'account.MoveLine',
    { id: debit.id },
    { amountResidual: debit.amountResidual },
    { amountResidual: minorText(debitResidual, scale), reconciled: debitResidual === 0n },
  )
  const creditWrite = await tx.db.compareAndSet(
    'account.MoveLine',
    { id: credit.id },
    { amountResidual: credit.amountResidual },
    { amountResidual: minorText(creditResidual, scale), reconciled: creditResidual === 0n },
  )
  if (
    (!('dryRun' in debitWrite) && !debitWrite.matched) ||
    (!('dryRun' in creditWrite) && !creditWrite.matched)
  )
    throw new Refusal('reconcileConcurrent')
  return [debit.moveId, credit.moveId]
}
