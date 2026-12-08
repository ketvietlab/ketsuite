import type { Ctx } from '@ketvietlab/ketjs'
import { ledgerOf } from '../../account/ledger.ts'
import { moneyMinor, minorText } from '../../account/money.ts'
import { reconcileLinesInTransaction } from '../../account/reconcile-lines.ts'
import { updatePaymentState } from '../../account/payment-state.ts'
import { ours, oursIn } from '../shared/scope.ts'

/** Apply posted custody/receipt credits to this order's posted invoices, on the caller's connection. */
export async function settleOrderCollections(ctx: Ctx, orderId: unknown) {
  const order = (await ours(ctx, 'sale.Order', { id: orderId }))[0]
  if (!order) return
  const { scale } = await ledgerOf(ctx)
  const saleLines = (await ours(ctx, 'sale.OrderLine', { orderId })).map((row) => row.id)
  const invoiceIds = new Set(
    (await oursIn(ctx, 'account.MoveLine', 'saleLineId', saleLines)).map((row) => row.moveId),
  )
  const receipts = new Set(
    (await ours(ctx, 'sale.Collection', { orderId }))
      .filter((row) => !['withdrawn', 'rejected'].includes(String(row.state)))
      .map((row) => row.moveId)
      .filter(Boolean),
  )
  const links = await ours(ctx, 'sale.OrderDeposit', { orderId })
  for (const payment of await oursIn(
    ctx,
    'account.Payment',
    'id',
    links.map((link) => link.paymentId),
  ))
    if (payment.state !== 'reversed' && payment.moveId) receipts.add(payment.moveId)
  if (!invoiceIds.size || !receipts.size) return
  const moveIds = [...new Set([...invoiceIds, ...receipts])]
  const moves = new Map(
    (await oursIn(ctx, 'account.Move', 'id', moveIds))
      .filter((row) => row.state === 'posted' && !row.reversedById)
      .map((row) => [row.id, row]),
  )
  const allLines = await oursIn(ctx, 'account.MoveLine', 'moveId', [...moves.keys()])
  const credits = allLines.filter(
    (row) =>
      receipts.has(row.moveId) &&
      moves.has(row.moveId) &&
      row.partnerId === order.partnerId &&
      moneyMinor(row.balance, scale) < 0n,
  )
  const debits = allLines.filter(
    (row) =>
      invoiceIds.has(row.moveId) &&
      moves.get(row.moveId)?.moveType === 'out_invoice' &&
      row.partnerId === order.partnerId &&
      moneyMinor(row.balance, scale) > 0n,
  )
  for (const debit of debits)
    for (const credit of credits) {
      if (debit.accountId !== credit.accountId) continue
      const freshDebit = (await ours(ctx, 'account.MoveLine', { id: debit.id }))[0]!,
        freshCredit = (await ours(ctx, 'account.MoveLine', { id: credit.id }))[0]!
      const owed = moneyMinor(freshDebit.amountResidual, scale),
        held = moneyMinor(freshCredit.amountResidual, scale),
        amount = owed < held ? owed : held
      if (amount <= 0n) continue
      const id = `collection-apply:${String(debit.id)}:${String(credit.id)}:${String(owed)}:${String(held)}`
      await reconcileLinesInTransaction(ctx, {
        id,
        debitMoveId: debit.id,
        creditMoveId: credit.id,
        amount: minorText(amount, scale),
        actorId: ctx.actor ?? null,
      })
      await updatePaymentState(ctx, debit.moveId)
    }
}
