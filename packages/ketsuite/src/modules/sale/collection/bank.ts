import type { Ctx, Row } from '@ketvietlab/ketjs'
import { ours } from '../shared/scope.ts'
import { refuseCollection } from './ledger.ts'

/** A statement line has one reconciliation slot; corrected attempts retain the prior snapshot in audit. */
export async function saveCollectionBankReconciliation(ctx: Ctx, row: Row) {
  const prior = (await ours(ctx, 'account.BankReconciliation', { transactionId: row.transactionId }))[0]
  if (!prior) {
    await ctx.db.insert('account.BankReconciliation', row)
    return
  }
  if (prior.state !== 'reversed') refuseCollection('transactionId', 'settled')
  const { id: requestId, ...values } = row
  await ctx.db.insert('account.AuditEvent', {
    id: `collection-bank-replace:${String(requestId)}`,
    subjectType: 'bank_reconciliation',
    subjectId: prior.id,
    action: 'replaced',
    actorId: ctx.actor ?? null,
    accountingDate: row.accountingDate,
    reason: null,
    relatedId: requestId,
    details: { previous: prior, nextRequestId: requestId },
    createdAt: new Date().toISOString(),
  })
  await ctx.db.update(
    'account.BankReconciliation',
    { id: prior.id },
    {
      ...values,
      before: { ...(row.before as Row), requestId },
      reversedAt: null,
      reversedBy: null,
      reversalReason: null,
    },
  )
}

export async function releaseCollectionBankReconciliation(ctx: Ctx, moveId: unknown, reason: string) {
  const matches = await ours(ctx, 'account.BankReconciliation', { moveId, state: 'posted' })
  for (const match of matches) {
    await ctx.db.update(
      'account.BankReconciliation',
      { id: match.id },
      {
        state: 'reversed',
        reversedAt: new Date().toISOString(),
        reversedBy: ctx.actor ?? null,
        reversalReason: reason,
      },
    )
    const transaction = (await ours(ctx, 'account.BankTransaction', { id: match.transactionId }))[0]!
    await ctx.db.update(
      'account.BankTransaction',
      { id: transaction.id },
      {
        moveId: null,
        reconcileState: 'unreconciled',
        revision: Number(transaction.revision) + 1,
        updatedAt: new Date().toISOString(),
      },
    )
  }
}
