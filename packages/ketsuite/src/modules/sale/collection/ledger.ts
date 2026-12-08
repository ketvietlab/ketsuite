import type { Ctx, Row } from '@ketvietlab/ketjs'
import { DraftMoveBoundaryError, insertDraftMove } from '../../account/draft-moves.ts'
import { ledgerOf } from '../../account/ledger.ts'
import { minorText } from '../../account/money.ts'
import { postMoveById } from '../../account/posting.ts'
import { reconcileLinesInTransaction } from '../../account/reconcile-lines.ts'
import { moneyMinor } from '../../account/money.ts'
import { updatePaymentState } from '../../account/payment-state.ts'
import { ours, oursIn, companyKey } from '../shared/scope.ts'

export class CollectionRefusal extends Error {
  readonly field: string
  readonly key: string
  constructor(field: string, key: string) {
    super(key)
    this.field = field
    this.key = key
  }
}
export const refuseCollection = (field: string, key: string): never => {
  throw new CollectionRefusal(field, key)
}
export async function collectionCommand(ctx: Ctx, body: (tx: Ctx) => Promise<Row>): Promise<Row> {
  try {
    return await ctx.tx(async (tx) => {
      // A company gate serializes custody, bank allocation and hand-in decisions on both adapters.
      const id = companyKey(tx, 'collections')
      await tx.db.insertIfAbsent('sale.CollectionLock', { id, revision: 0 })
      // UPDATE takes a row lock even when the value is unchanged. A contender waits,
      // then reads committed balances; a revision CAS would spuriously reject it.
      await tx.db.update('sale.CollectionLock', { id }, { revision: 0 })
      return body(tx)
    })
  } catch (error) {
    if (error instanceof CollectionRefusal)
      return { ok: false, errors: [{ field: error.field, messageKey: `sale.collection.error.${error.key}` }] }
    if (error instanceof DraftMoveBoundaryError)
      return { ok: false, errors: [{ field: error.field, messageKey: 'sale.collection.error.posting' }] }
    throw error
  }
}

/** Only called with a transaction context. No ledger row survives a refused domain operation. */
export async function postCollectionEntry(
  ctx: Ctx,
  input: { id: string; journalId: unknown; date: string; ref: string; sourceModule?: string },
  pairs: {
    amount: bigint
    debit: unknown
    credit: unknown
    debitPartner?: unknown
    creditPartner?: unknown
  }[],
) {
  const { currency, scale } = await ledgerOf(ctx)
  const lines: Row[] = []
  for (const [index, pair] of pairs.entries()) {
    if (pair.amount <= 0n) continue
    for (const side of ['debit', 'credit'] as const) {
      const account = (await ours(ctx, 'account.Account', { id: pair[side] }))[0]
      if (!account || account.active === false) refuseCollection('accountId', 'configuration')
      lines.push({
        id:
          pairs.length === 1 && side === 'credit'
            ? `${input.id}:counterpart`
            : `${input.id}:${index}:${side}`,
        moveId: input.id,
        accountId: account!.id,
        name: input.ref,
        partnerId: pair[`${side}Partner`] ?? null,
        quantity: '0',
        priceUnit: '0',
        discount: '0',
        debit: minorText(side === 'debit' ? pair.amount : 0n, scale),
        credit: minorText(side === 'credit' ? pair.amount : 0n, scale),
        balance: minorText(side === 'debit' ? pair.amount : -pair.amount, scale),
        amountResidual: minorText(account!.reconcile === true ? pair.amount : 0n, scale),
        reconciled: false,
        sequence: lines.length + 1,
      })
    }
  }
  if (!lines.length) refuseCollection('amount', 'amount')
  await insertDraftMove(ctx, {
    move: {
      id: input.id,
      name: input.id,
      ref: input.ref,
      date: `${input.date}T12:00:00.000Z`,
      accountingDate: input.date,
      moveType: 'entry',
      sourceModule: input.sourceModule ?? 'sale',
      collectionOwned: true,
      state: 'draft',
      journalId: input.journalId,
      currency,
      amountUntaxed: '0',
      amountTax: '0',
      amountTotal: '0',
      paymentState: 'not_paid',
      revision: 0,
    },
    lines,
  })
  const posted = await postMoveById(ctx, input.id, undefined, { inTransaction: true })
  if (posted.ok !== true) {
    const errors = posted.errors as Row[] | undefined
    refuseCollection(
      'date',
      /\.period(?:Kind)?Locked$/.test(String(errors?.[0]?.code)) ? 'periodLocked' : 'posting',
    )
  }
  return input.id
}

export async function reverseCollectionEntry(
  ctx: Ctx,
  moveId: unknown,
  id: string,
  date: string,
  reason: string,
) {
  const move = (await ours(ctx, 'account.Move', { id: moveId }))[0]
  if (move?.state !== 'posted') refuseCollection('moveId', 'posting')
  const lines = await ours(ctx, 'account.MoveLine', { moveId })
  const { scale } = await ledgerOf(ctx)
  // Undo only this workflow's automatic invoice allocations. Manual settlements remain protected.
  const lineIds = lines.map((line) => line.id)
  const matches = new Map(
    [
      ...(await oursIn(ctx, 'account.PartialReconcile', 'debitMoveId', lineIds)),
      ...(await oursIn(ctx, 'account.PartialReconcile', 'creditMoveId', lineIds)),
    ].map((match) => [match.id, match]),
  )
  for (const match of matches.values()) {
    if (match.state === 'reversed' || !String(match.id).startsWith('collection-apply:')) continue
    for (const lineId of [match.debitMoveId, match.creditMoveId]) {
      const line = (await ours(ctx, 'account.MoveLine', { id: lineId }))[0]!
      const balance = moneyMinor(line.balance, scale),
        residual = moneyMinor(line.amountResidual, scale) + moneyMinor(match.amount, scale)
      if (residual > (balance < 0n ? -balance : balance)) refuseCollection('moveId', 'settled')
      await ctx.db.update(
        'account.MoveLine',
        { id: line.id },
        { amountResidual: minorText(residual, scale), reconciled: false },
      )
      const ownLine = lines.find((item) => item.id === line.id)
      if (ownLine) Object.assign(ownLine, { amountResidual: minorText(residual, scale), reconciled: false })
      await updatePaymentState(ctx, line.moveId)
    }
    await ctx.db.update(
      'account.PartialReconcile',
      { id: match.id },
      {
        state: 'reversed',
        reversedAt: new Date().toISOString(),
        reversedBy: ctx.actor ?? null,
        reversalReason: reason,
      },
    )
  }
  for (const line of lines) {
    const account = (await ours(ctx, 'account.Account', { id: line.accountId }))[0]
    const balance = moneyMinor(line.balance, scale)
    if (
      account?.reconcile === true &&
      moneyMinor(line.amountResidual, scale) !== (balance < 0n ? -balance : balance)
    )
      refuseCollection('moveId', 'settled')
  }
  const values = (row: Row) =>
    Object.fromEntries(Object.entries(row).filter(([key]) => !['companyId', 'branchId'].includes(key)))
  const reversed = lines.map((line) => ({
    ...values(line),
    id: `${id}:${String(line.id)}`,
    moveId: id,
    debit: line.credit,
    credit: line.debit,
    balance: String(line.balance).startsWith('-')
      ? String(line.balance).slice(1)
      : `-${String(line.balance)}`,
  }))
  await insertDraftMove(ctx, {
    move: {
      ...values(move!),
      id,
      name: id,
      state: 'draft',
      date: `${date}T12:00:00.000Z`,
      accountingDate: date,
      ref: reason,
      postedAt: null,
      revision: 0,
      reversalOfId: moveId,
    },
    lines: reversed,
  })
  const posted = await postMoveById(ctx, id, undefined, { inTransaction: true })
  if (posted.ok !== true) {
    const errors = posted.errors as Row[] | undefined
    refuseCollection(
      'date',
      /\.period(?:Kind)?Locked$/.test(String(errors?.[0]?.code)) ? 'periodLocked' : 'posting',
    )
  }
  for (const line of lines) {
    if (moneyMinor(line.amountResidual, scale) <= 0n) continue
    const debitFirst = moneyMinor(line.balance, scale) > 0n
    await reconcileLinesInTransaction(ctx, {
      id: `${id}:close:${String(line.id)}`,
      debitMoveId: debitFirst ? line.id : `${id}:${String(line.id)}`,
      creditMoveId: debitFirst ? `${id}:${String(line.id)}` : line.id,
      amount: line.amountResidual,
      actorId: ctx.actor ?? null,
      reason,
      date: `${date}T12:00:00.000Z`,
    })
  }
  await ctx.db.update('account.Move', { id: moveId }, { reversedById: id })
  return id
}

export const COLLECTION_LEDGER_EFFECTS = [
  'read:company.Company',
  'read:company.Branch',
  'read:partner.Partner',
  'read:account.Account',
  'read:account.Journal',
  'write:account.Journal',
  'read:account.Move',
  'write:account.Move',
  'read:account.MoveLine',
  'write:account.MoveLine',
  'read:account.PeriodPolicy',
  'write:account.PeriodPolicy',
  'write:account.AuditEvent',
  'read:sale.CollectionLock',
  'write:sale.CollectionLock',
  'read:account.PartialReconcile',
  'write:account.PartialReconcile',
  'read:sale.OrderLine',
]
