import { defineFn } from '@ketvietlab/ketjs'
import type { Ctx, FnSpec, Row } from '@ketvietlab/ketjs'
import { minorText, moneyMinor, scaleOf } from '../../account/money.ts'
import {
  collectionCommand,
  postCollectionEntry,
  reverseCollectionEntry,
  refuseCollection,
} from '../../sale/collection/ledger.ts'
import { fundOf } from '../../sale/collection/collections.ts'
import { COLLECTION_EFFECTS } from '../../sale/collection/collections-functions.ts'
import { branchFundBalance } from '../../sale/collection/funds.ts'
import { appendAudit, claimSessionRevision, currencyOf, invalid, n, now } from './helpers.ts'

async function recordCashMovement(ctx: Ctx, args: Row) {
  if (!['in', 'out'].includes(String(args.direction)))
    return invalid('direction', 'cash movement direction must be in or out')
  if (!String(args.reason).trim()) return invalid('reason', 'cash movement requires a reason')
  const session = (await ctx.db.select('pos.Session', { id: args.sessionId }))[0]
  if (session?.state !== 'opened') return invalid('state', 'cash movement requires an open shift')
  const scale = scaleOf(await currencyOf(ctx))
  const amount = moneyMinor(args.amount, scale)
  if (amount <= 0n) return invalid('amount', 'cash movement amount must be positive')
  const existing = (await ctx.db.select('pos.CashMovement', { id: args.id }))[0]
  if (existing) {
    const same =
      existing.sessionId === args.sessionId &&
      existing.direction === args.direction &&
      moneyMinor(existing.amount, scale) === amount
    return same
      ? { ok: true, id: args.id, revision: n(session.revision) }
      : invalid('id', 'cash movement id is already used by a different command')
  }
  const claim = await claimSessionRevision(ctx, args.sessionId, args.expectedRevision)
  if (claim.ok !== true) return claim
  await ctx.db.insert('pos.CashMovement', {
    id: args.id,
    sessionId: args.sessionId,
    configId: session.configId,
    direction: args.direction,
    amount: minorText(amount, scale),
    reason: String(args.reason),
    note: args.note ?? null,
    actorId: args.actorId,
    deviceId: args.deviceId ?? null,
    occurredAt: now(),
    reversalOfId: null,
  })
  await appendAudit(ctx, {
    id: `cash-movement:${String(args.id)}:recorded`,
    subjectType: 'cash_movement',
    subjectId: String(args.id),
    configId: session.configId,
    sessionId: args.sessionId,
    action: 'cash_movement.recorded',
    actorId: args.actorId,
    deviceId: args.deviceId,
    reason: args.reason,
    relatedId: args.sessionId,
    details: { direction: args.direction, amount: minorText(amount, scale), revision: claim.revision },
  })
  return { ok: true, id: args.id, revision: claim.revision }
}

async function reverseCashMovement(ctx: Ctx, args: Row) {
  if (!String(args.reason).trim()) return invalid('reason', 'cash movement reversal requires a reason')
  const session = (await ctx.db.select('pos.Session', { id: args.sessionId }))[0]
  if (session?.state !== 'opened') return invalid('state', 'cash movement reversal requires an open shift')
  const original = (await ctx.db.select('pos.CashMovement', { id: args.movementId }))[0]
  if (!original || original.sessionId !== args.sessionId)
    return invalid('movementId', 'cash movement does not belong to this shift')
  if (original.reversalOfId) return invalid('movementId', 'a reversal cannot itself be reversed')
  const prior = (await ctx.db.select('pos.CashMovement', { reversalOfId: args.movementId }))[0]
  if (prior)
    return prior.id === args.id
      ? { ok: true, id: prior.id, revision: n(session.revision) }
      : invalid('movementId', 'cash movement is already reversed')
  const claim = await claimSessionRevision(ctx, args.sessionId, args.expectedRevision)
  if (claim.ok !== true) return claim
  await ctx.db.insert('pos.CashMovement', {
    id: args.id,
    sessionId: args.sessionId,
    configId: session.configId,
    direction: original.direction === 'in' ? 'out' : 'in',
    amount: original.amount,
    reason: String(args.reason),
    note: args.note ?? null,
    actorId: args.actorId,
    deviceId: args.deviceId ?? null,
    occurredAt: now(),
    reversalOfId: original.id,
  })
  await appendAudit(ctx, {
    id: `cash-movement:${String(args.id)}:reversed`,
    subjectType: 'cash_movement',
    subjectId: String(args.id),
    configId: session.configId,
    sessionId: args.sessionId,
    action: 'cash_movement.reversed',
    actorId: args.actorId,
    deviceId: args.deviceId,
    reason: args.reason,
    relatedId: original.id,
    details: { sessionId: args.sessionId, amount: original.amount, revision: claim.revision },
  })
  return { ok: true, id: args.id, revision: claim.revision }
}

async function movementFund(ctx: Ctx, sessionId: unknown) {
  const session = (await ctx.db.select('pos.Session', { id: sessionId }))[0]
  const config = session ? (await ctx.db.select('pos.Config', { id: session.configId }))[0] : null
  return config?.branchFundId ? fundOf(ctx, config.branchFundId) : null
}
export async function recordCashMovementHandler(ctx: Ctx, args: Row) {
  const fund = await movementFund(ctx, args.sessionId)
  if (!fund) return recordCashMovement(ctx, args)
  return collectionCommand(ctx, async (tx) => {
    const prior = (await tx.db.select('pos.CashMovement', { id: args.id }))[0]
    if (prior && prior.counterpartAccountId !== args.counterpartAccountId) refuseCollection('id', 'reused')
    if (!args.counterpartAccountId || args.counterpartAccountId === fund.cashAccountId)
      refuseCollection('counterpartAccountId', 'configuration')
    const scale = scaleOf(await currencyOf(tx)),
      amount = moneyMinor(args.amount, scale)
    const journal = (await tx.db.select('account.Journal', { id: fund.journalId }))[0]!
    if (args.counterpartAccountId === journal.defaultAccountId)
      refuseCollection('counterpartAccountId', 'configuration')
    if (
      !prior &&
      args.direction === 'out' &&
      amount > moneyMinor((await branchFundBalance(tx, fund)).balance, scale)
    )
      refuseCollection('amount', 'exceeds')
    const result = await recordCashMovement(tx, { ...args, actorId: tx.actor ?? args.actorId })
    if (result.ok !== true || prior) return result
    const moveId = `pos-cash:${String(args.id)}`
    await postCollectionEntry(
      tx,
      {
        id: moveId,
        journalId: fund.journalId,
        date: now().slice(0, 10),
        ref: String(args.reason),
        sourceModule: 'pos',
      },
      [
        {
          amount,
          debit: args.direction === 'in' ? journal.defaultAccountId : args.counterpartAccountId,
          credit: args.direction === 'in' ? args.counterpartAccountId : journal.defaultAccountId,
        },
      ],
    )
    await tx.db.update(
      'pos.CashMovement',
      { id: args.id },
      { accountMoveId: moveId, counterpartAccountId: args.counterpartAccountId },
    )
    return result
  })
}
export async function reverseCashMovementHandler(ctx: Ctx, args: Row) {
  const fund = await movementFund(ctx, args.sessionId)
  if (!fund) return reverseCashMovement(ctx, args)
  return collectionCommand(ctx, async (tx) => {
    const prior = (await tx.db.select('pos.CashMovement', { id: args.id }))[0]
    const original = (await tx.db.select('pos.CashMovement', { id: args.movementId }))[0]
    const result = await reverseCashMovement(tx, { ...args, actorId: tx.actor ?? args.actorId })
    if (result.ok !== true || prior) return result
    if (!original?.accountMoveId) refuseCollection('movementId', 'missing')
    const moveId = `pos-cash-reverse:${String(args.id)}`
    await reverseCollectionEntry(tx, original!.accountMoveId, moveId, now().slice(0, 10), String(args.reason))
    await tx.db.update(
      'pos.CashMovement',
      { id: args.id },
      { accountMoveId: moveId, counterpartAccountId: original!.counterpartAccountId },
    )
    return result
  })
}

export const cashFunctions: Record<string, FnSpec> = {
  recordCashMovement: defineFn({
    input: {
      id: 'id',
      sessionId: 'id',
      direction: 'text',
      amount: 'decimal',
      counterpartAccountId: 'id?',
      reason: 'text',
      note: 'text?',
      actorId: 'text',
      deviceId: 'text?',
      expectedRevision: 'int',
    },
    output: { ok: 'bool', id: 'id?', revision: 'int?', errors: 'json?' },
    effects: [
      ...COLLECTION_EFFECTS,
      'read:pos.Config',
      'read:pos.Session',
      'write:pos.Session',
      'read:pos.CashMovement',
      'write:pos.CashMovement',
      'read:company.Company',
      'write:pos.AuditEvent',
    ],
    idempotent: true,
    agent: true,
    handler: recordCashMovementHandler,
  }),
  reverseCashMovement: defineFn({
    input: {
      id: 'id',
      sessionId: 'id',
      movementId: 'id',
      expectedRevision: 'int',
      reason: 'text',
      note: 'text?',
      actorId: 'text',
      deviceId: 'text?',
    },
    output: { ok: 'bool', id: 'id?', revision: 'int?', errors: 'json?' },
    effects: [
      ...COLLECTION_EFFECTS,
      'read:pos.Config',
      'read:pos.Session',
      'write:pos.Session',
      'read:pos.CashMovement',
      'write:pos.CashMovement',
      'write:pos.AuditEvent',
    ],
    idempotent: true,
    agent: true,
    handler: reverseCashMovementHandler,
  }),
}
