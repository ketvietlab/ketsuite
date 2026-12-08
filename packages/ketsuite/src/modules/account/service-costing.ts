/** Service allocation owns frozen evidence and proposals. Accounting owns every ledger write. */
import { createHash } from 'node:crypto'
import { defineFn, isDateText } from '@ketvietlab/ketjs'
import type { Ctx, FnSpec, Row } from '@ketvietlab/ketjs'
import { insertDraftMove, DraftMoveBoundaryError } from './draft-moves.ts'
import { claimServiceCostFence, claimedServiceCostLines } from './service-costing-source.ts'
import { ledgerOf, postedMoves, linesOfMoves } from './ledger.ts'
import { minorText, moneyMinor } from './money.ts'
import { postMoveById } from './posting.ts'
import { postMoveFunction } from './functions/posting.ts'

const now = () => new Date().toISOString()
const stable = (value: unknown): string =>
  Array.isArray(value)
    ? `[${value.map(stable).join(',')}]`
    : value && typeof value === 'object'
      ? `{${Object.entries(value as Row)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`)
          .join(',')}}`
      : (JSON.stringify(value) ?? 'null')
const hash = (value: unknown) => createHash('sha256').update(stable(value)).digest('hex')
class CostRefusal extends Error {
  readonly key: string
  constructor(key: string) {
    super(key)
    this.key = key
  }
}
const requireCost: (condition: unknown, key: string) => asserts condition = (condition, key) => {
  if (!condition) throw new CostRefusal(key)
}
const rows = (value: unknown): Row[] => {
  requireCost(
    Array.isArray(value) && value.every((r) => r && typeof r === 'object' && !Array.isArray(r)),
    'input',
  )
  return value as Row[]
}
const txRun = async (ctx: Ctx, work: (tx: Ctx) => Promise<unknown>) => {
  try {
    return await ctx.tx(async (tx) => {
      requireCost(await claimServiceCostFence(tx), 'concurrent')
      return work(tx)
    })
  } catch (error) {
    if (error instanceof CostRefusal)
      return {
        ok: false,
        errors: [
          { field: 'costing', code: `account.error.serviceCost.${error.key}`, message: error.message },
        ],
      }
    if (error instanceof DraftMoveBoundaryError || error instanceof RangeError || error instanceof TypeError)
      return {
        ok: false,
        errors: [{ field: 'costing', code: 'account.error.serviceCost.input', message: error.message }],
      }
    throw error
  }
}
const models = [
  'ServiceCostObject',
  'CostingFence',
  'CostSourceClaim',
  'ServiceCostProposal',
  'CostRun',
  'CostPolicy',
  'CostInput',
]
const readEffects = [
  ...models.map((m) => `read:account.${m}`),
  'read:account.Move',
  'read:account.MoveLine',
  'read:account.Account',
  'read:account.Journal',
  'read:company.Company',
]
const writeEffects = [
  ...readEffects,
  ...models.map((m) => `write:account.${m}`),
  'write:account.Move',
  'write:account.MoveLine',
  'write:account.AuditEvent',
]
const postingEffects = [...new Set([...writeEffects, ...postMoveFunction.effects!])]
const spec = (input: FnSpec['input'], handler: FnSpec['handler'], write = true, posting = false) =>
  defineFn({
    input,
    effects: posting ? postingEffects : write ? writeEffects : readEffects,
    ...(write ? { idempotent: true } : {}),
    agent: true,
    handler,
  })

/** Signed largest-remainder allocation, tied by target order, never floating-point money. */
export function shareServiceCost(amount: bigint, weights: bigint[]): bigint[] {
  const total = weights.reduce((a, b) => a + b, 0n)
  requireCost(weights.every((w) => w >= 0n) && (amount === 0n || total > 0n), 'basis')
  if (!total) return weights.map(() => 0n)
  const sign = amount < 0n ? -1n : 1n,
    absolute = amount * sign
  const result = weights.map((w) => (absolute * w) / total)
  let remaining = absolute - result.reduce((a, b) => a + b, 0n)
  const order = weights
    .map((w, i) => ({ i, rest: (absolute * w) % total }))
    .sort((a, b) => (a.rest === b.rest ? a.i - b.i : a.rest > b.rest ? -1 : 1))
  for (const { i } of order) {
    if (!remaining) break
    result[i]! += 1n
    remaining--
  }
  return result.map((n) => n * sign)
}
async function sources(ctx: Ctx, args: Row, includeClaimed = false): Promise<Row[]> {
  requireCost(
    isDateText(args.dateFrom) && isDateText(args.dateTo) && String(args.dateFrom) <= String(args.dateTo),
    'dates',
  )
  requireCost(Array.isArray(args.sourceAccountIds) && args.sourceAccountIds.length > 0, 'accounts')
  const ids = new Set(args.sourceAccountIds as string[])
  const accounts = new Map((await ctx.db.select('account.Account')).map((a) => [String(a.id), a]))
  requireCost(
    [...ids].every((id) => accounts.has(id)),
    'accounts',
  )
  const moves = await postedMoves(ctx, args.dateFrom, args.dateTo)
  const lines = (await linesOfMoves(ctx, [...moves.keys()])).filter((line) => ids.has(String(line.accountId)))
  const claims = includeClaimed
    ? new Set<string>()
    : await claimedServiceCostLines(
        ctx,
        lines.map((line) => String(line.id)),
      )
  const { scale } = await ledgerOf(ctx)
  return lines
    .flatMap((line) => {
      const move = moves.get(String(line.moveId))
      if (
        !move ||
        move.sourceModule === 'costing' ||
        !ids.has(String(line.accountId)) ||
        (!includeClaimed && claims.has(String(line.id)))
      )
        return []
      const amount = moneyMinor(line.debit, scale) - moneyMinor(line.credit, scale)
      if (!amount) return []
      return [
        {
          id: line.id,
          moveId: move.id,
          document: move.name,
          date: move.accountingDate ?? String(move.date).slice(0, 10),
          accountId: line.accountId,
          account: accounts.get(String(line.accountId))!.code,
          name: line.name,
          amount: minorText(amount, scale),
          fingerprint: hash({ line, state: move.state, reversal: move.reversedById ?? null }),
        },
      ]
    })
    .sort((a, b) => String(a.id).localeCompare(String(b.id)))
}
const audit = (ctx: Ctx, id: unknown, action: string) =>
  ctx.db.insertIfAbsent('account.AuditEvent', {
    id: `service-cost:${String(id)}:${action}`,
    subjectType: 'service_cost',
    subjectId: id,
    action,
    actorId: ctx.actor ?? null,
    accountingDate: null,
    reason: null,
    relatedId: null,
    details: {},
    createdAt: now(),
  })
async function proposal(ctx: Ctx, id: unknown): Promise<Row> {
  const p = (await ctx.db.select('account.ServiceCostProposal', { id }))[0]
  requireCost(p, 'missing')
  return p
}
async function runSnapshot(ctx: Ctx, id: unknown): Promise<Row> {
  const run = (await ctx.db.select('account.CostRun', { id }))[0]
  requireCost(run && (run.snapshot as Row)?.type === 'service_allocation', 'missing')
  return run.snapshot as Row
}
async function applied(ctx: Ctx, p: Row): Promise<boolean> {
  const move = p.moveId ? (await ctx.db.select('account.Move', { id: p.moveId }))[0] : null
  return move?.state === 'posted' && !p.reversalMoveId && !move.reversedById
}
async function checkSourceSnapshot(ctx: Ctx, snapshot: Row) {
  const live = new Map((await sources(ctx, snapshot, true)).map((s) => [String(s.id), s]))
  for (const old of rows(snapshot.sources))
    requireCost(live.get(String(old.id))?.fingerprint === old.fingerprint, 'drift')
}
async function draft(ctx: Ctx, p: Row, reversal = false) {
  const { currency, scale } = await ledgerOf(ctx)
  const id = `${reversal ? 'service-cost-reversal' : 'service-cost'}:${String(p.id)}`
  const values = rows((p.snapshot as Row).lines)
  const lines = values.map((v, i) => {
    const balance = moneyMinor(v.balance, scale) * (reversal ? -1n : 1n)
    return {
      id: `${id}:${i + 1}`,
      moveId: id,
      name: v.name,
      accountId: v.accountId,
      debit: minorText(balance > 0n ? balance : 0n, scale),
      credit: minorText(balance < 0n ? -balance : 0n, scale),
      balance: minorText(balance, scale),
      quantity: '1',
      priceUnit: '0',
      discount: '0',
      amountResidual: '0',
      reconciled: false,
      sequence: (i + 1) * 10,
    }
  })
  await insertDraftMove(ctx, {
    move: {
      id,
      name: '/',
      ref: `${reversal ? 'REV' : p.kind === 'allocation' ? 'GT' : 'NT'}/${String(p.runId)}`,
      date: `${String(p.accountingDate)}T00:00:00.000Z`,
      accountingDate: p.accountingDate,
      documentDate: p.accountingDate,
      moveType: 'entry',
      state: 'draft',
      journalId: p.journalId,
      paymentState: 'not_paid',
      currency,
      sourceModule: 'costing',
      ...(reversal ? { reversalOfId: p.moveId } : {}),
    },
    lines,
  })
  return id
}
export const serviceCostingFunctions: Record<string, FnSpec> = {
  saveServiceCostObject: spec({ id: 'id', code: 'text', name: 'text' }, (ctx, args) =>
    txRun(ctx, async (tx) => {
      args = { ...args, code: String(args.code).trim(), name: String(args.name).trim() }
      requireCost(args.code && args.name, 'input')
      const existing = (await tx.db.select('account.ServiceCostObject', { id: args.id }))[0]
      if (existing) {
        requireCost(existing.code === args.code && existing.name === args.name, 'changed')
        return { ok: true, id: existing.id }
      }
      requireCost(!(await tx.db.select('account.ServiceCostObject', { code: args.code }))[0], 'objectCode')
      await tx.db.insert('account.ServiceCostObject', {
        id: args.id,
        code: String(args.code).trim(),
        name: String(args.name).trim(),
        createdAt: now(),
      })
      return { ok: true, id: args.id }
    }),
  ),
  listServiceCostObjects: spec({}, async (ctx) => ctx.db.select('account.ServiceCostObject'), false),
  listServiceCostSources: spec(
    { dateFrom: 'date', dateTo: 'date', sourceAccountIds: 'json' },
    async (ctx, args) => {
      try {
        return await sources(ctx, args)
      } catch (error) {
        if (error instanceof CostRefusal)
          return {
            ok: false,
            errors: [{ code: `account.error.serviceCost.${error.key}`, message: error.message }],
          }
        throw error
      }
    },
    false,
  ),
  createServiceCostRun: spec(
    {
      id: 'id',
      name: 'text',
      dateFrom: 'date',
      dateTo: 'date',
      sourceAccountIds: 'json',
      journalId: 'id',
      wipAccountId: 'id',
      expenseAccountId: 'id',
      basis: 'text',
      targets: 'json',
      sources: 'json',
    },
    (ctx, args) =>
      txRun(ctx, async (tx) => {
        const requestHash = hash(args),
          existing = (await tx.db.select('account.ServiceCostProposal', { id: args.id }))[0]
        if (existing) {
          requireCost(existing.requestHash === requestHash, 'changed')
          return { ok: true, id: args.id }
        }
        requireCost(
          String(args.name).trim() && ['quantity', 'coefficient', 'direct'].includes(String(args.basis)),
          'input',
        )
        const { scale } = await ledgerOf(tx)
        const objects = new Map(
          (await tx.db.select('account.ServiceCostObject')).map((o) => [String(o.id), o]),
        )
        const targets = rows(args.targets)
          .map((t) => {
            const o = objects.get(String(t.objectId))
            requireCost(o, 'object')
            const quantity = moneyMinor(String(t.quantity ?? '0'), 6),
              coefficient = moneyMinor(String(t.coefficient ?? '1'), 6)
            requireCost(quantity >= 0n && coefficient > 0n, 'basis')
            return {
              objectId: o.id,
              code: o.code,
              name: o.name,
              quantity: minorText(quantity, 6),
              coefficient: minorText(coefficient, 6),
            }
          })
          .sort((a, b) => String(a.objectId).localeCompare(String(b.objectId)))
        requireCost(
          targets.length > 0 &&
            targets.length <= 200 &&
            new Set(targets.map((t) => t.objectId)).size === targets.length,
          'object',
        )
        const live = new Map((await sources(tx, args)).map((s) => [String(s.id), s]))
        const picked = rows(args.sources)
          .map((s): Row => {
            const source = live.get(String(s.lineId))
            requireCost(source, 'source')
            requireCost(!s.objectId || targets.some((t) => t.objectId === s.objectId), 'object')
            return { ...source, objectId: s.objectId || null }
          })
          .sort((a, b) => String(a.id).localeCompare(String(b.id)))
        requireCost(
          picked.length > 0 &&
            picked.length <= 2000 &&
            new Set(picked.map((s) => s.id)).size === picked.length,
          'source',
        )
        const accounts = new Map((await tx.db.select('account.Account')).map((a) => [String(a.id), a]))
        requireCost(
          args.wipAccountId !== args.expenseAccountId &&
            [args.wipAccountId, args.expenseAccountId, ...picked.map((s) => s.accountId)].every(
              (id) =>
                accounts.get(String(id))?.active !== false &&
                accounts.has(String(id)) &&
                !accounts.get(String(id))?.reconcile,
            ),
          'accounts',
        )
        requireCost(
          (await tx.db.select('account.Journal', { id: args.journalId }))[0]?.type === 'general',
          'accounts',
        )
        const direct = targets.map((t) =>
          picked
            .filter((s) => s.objectId === t.objectId)
            .reduce((sum, s) => sum + moneyMinor(s.amount, scale), 0n),
        )
        const weights = targets.map((t, i) =>
          args.basis === 'direct'
            ? direct[i]!
            : moneyMinor(t.quantity, 6) * (args.basis === 'coefficient' ? moneyMinor(t.coefficient, 6) : 1n),
        )
        const shares = targets.map(() => 0n)
        for (const s of picked.filter((s) => !s.objectId))
          shareServiceCost(moneyMinor(s.amount, scale), weights).forEach((v, i) => {
            shares[i]! += v
          })
        const results = targets.map((t, i) => {
          const total = direct[i]! + shares[i]!
          requireCost(total >= 0n, 'negative')
          return {
            ...t,
            direct: minorText(direct[i]!, scale),
            shared: minorText(shares[i]!, scale),
            total: minorText(total, scale),
          }
        })
        requireCost(
          results.some((r) => moneyMinor(r.total, scale) > 0n),
          'source',
        )
        const lines: Row[] = []
        for (const s of picked)
          if (s.accountId !== args.wipAccountId)
            lines.push({
              accountId: s.accountId,
              name: s.name,
              balance: minorText(-moneyMinor(s.amount, scale), scale),
            })
        const transfer = picked
          .filter((s) => s.accountId !== args.wipAccountId)
          .reduce((n, s) => n + moneyMinor(s.amount, scale), 0n)
        if (transfer)
          lines.push({ accountId: args.wipAccountId, name: args.name, balance: minorText(transfer, scale) })
        const snapshot = {
          type: 'service_allocation',
          name: args.name,
          dateFrom: args.dateFrom,
          dateTo: args.dateTo,
          sourceAccountIds: args.sourceAccountIds,
          basis: args.basis,
          sources: picked,
          results,
          lines,
        }
        const policyId = `service-allocation-v1:${tx.scope.company}`
        await tx.db.insertIfAbsent('account.CostPolicy', {
          id: policyId,
          name: 'Service allocation',
          method: 'actual_pool',
          pools: [],
          drivers: [],
          tolerance: '0',
          version: 1,
          active: true,
        })
        await tx.db.insert('account.CostRun', {
          id: args.id,
          policyId,
          periodKey: `${String(args.dateFrom)}/${String(args.dateTo)}`,
          version: 1,
          identityChecksum: hash({ id: args.id, requestHash }),
          inputChecksum: hash(picked),
          outputChecksum: hash(snapshot),
          activeLockKey: null,
          state: 'finalized',
          snapshot,
          progress: picked.length,
          checkpoint: null,
          cancelRequested: false,
          createdAt: now(),
          finalizedAt: now(),
        })
        for (const s of picked) {
          const claim = (await tx.db.select('account.CostSourceClaim', { id: s.id }))[0]
          requireCost(!claim?.active, 'source')
          if (claim)
            await tx.db.update('account.CostSourceClaim', { id: s.id }, { runId: args.id, active: true })
          else
            await tx.db.insert('account.CostSourceClaim', {
              id: s.id,
              lineId: s.id,
              runId: args.id,
              active: true,
            })
          await tx.db.insert('account.CostInput', {
            id: `${String(args.id)}:${String(s.id)}`,
            runId: args.id,
            source: 'accounting',
            sourceId: s.id,
            fingerprint: s.fingerprint,
            facts: s,
            capturedAt: now(),
          })
        }
        await tx.db.insert('account.ServiceCostProposal', {
          id: args.id,
          runId: args.id,
          kind: 'allocation',
          state: 'proposed',
          requestHash,
          accountingDate: args.dateTo,
          journalId: args.journalId,
          wipAccountId: args.wipAccountId,
          expenseAccountId: args.expenseAccountId,
          snapshot,
          moveId: null,
          reversalMoveId: null,
          createdBy: tx.actor ?? null,
          approvedBy: null,
          approvedAt: null,
          createdAt: now(),
        })
        await audit(tx, args.id, 'proposed')
        return { ok: true, id: args.id }
      }),
  ),
  createServiceCostRecognition: spec(
    { id: 'id', runId: 'id', accountingDate: 'date', targets: 'json' },
    (ctx, args) =>
      txRun(ctx, async (tx) => {
        const requestHash = hash(args),
          existing = (await tx.db.select('account.ServiceCostProposal', { id: args.id }))[0]
        if (existing) {
          requireCost(existing.requestHash === requestHash, 'changed')
          return { ok: true, id: args.id }
        }
        const allocation = await proposal(tx, args.runId)
        requireCost(
          allocation.kind === 'allocation' &&
            ((await applied(tx, allocation)) || allocation.state === 'allocated'),
          'notApplied',
        )
        requireCost(
          isDateText(args.accountingDate) && String(args.accountingDate) >= String(allocation.accountingDate),
          'dates',
        )
        const snapshot = await runSnapshot(tx, args.runId),
          { scale } = await ledgerOf(tx),
          results = rows(snapshot.results)
        const prior = (await tx.db.select('account.ServiceCostProposal', { runId: args.runId })).filter(
          (p) => p.kind === 'recognition' && !['cancelled', 'reversed'].includes(String(p.state)),
        )
        requireCost(
          prior.every((p) => p.state === 'posted'),
          'pending',
        )
        const requested = rows(args.targets),
          seen = new Set<string>(),
          lines: Row[] = [],
          recognized: Row[] = []
        for (const t of requested) {
          const id = String(t.objectId),
            result = results.find((r) => r.objectId === id)
          requireCost(result && !seen.has(id), 'object')
          seen.add(id)
          const percent = moneyMinor(String(t.percent), 2)
          requireCost(percent >= 0n && percent <= 10000n, 'percent')
          const cost = moneyMinor(result.total, scale),
            total = (cost * percent + 5000n) / 10000n
          const previous = prior.reduce(
            (sum, p) =>
              sum +
              rows((p.snapshot as Row).recognized)
                .filter((r) => r.objectId === id)
                .reduce((n, r) => n + moneyMinor(r.amount, scale), 0n),
            0n,
          )
          requireCost(total >= previous, 'percent')
          const amount = total - previous
          if (!amount) continue
          recognized.push({
            objectId: id,
            name: result.name,
            percent: minorText(percent, 2),
            amount: minorText(amount, scale),
          })
          lines.push(
            { accountId: allocation.expenseAccountId, name: result.name, balance: minorText(amount, scale) },
            { accountId: allocation.wipAccountId, name: result.name, balance: minorText(-amount, scale) },
          )
        }
        requireCost(lines.length, 'percent')
        await tx.db.insert('account.ServiceCostProposal', {
          id: args.id,
          runId: args.runId,
          kind: 'recognition',
          state: 'proposed',
          requestHash,
          accountingDate: args.accountingDate,
          journalId: allocation.journalId,
          wipAccountId: allocation.wipAccountId,
          expenseAccountId: allocation.expenseAccountId,
          snapshot: { lines, recognized },
          moveId: null,
          reversalMoveId: null,
          createdBy: tx.actor ?? null,
          approvedBy: null,
          approvedAt: null,
          createdAt: now(),
        })
        await audit(tx, args.id, 'proposed')
        return { ok: true, id: args.id, runId: args.runId }
      }),
  ),
  approveServiceCostProposal: spec({ id: 'id' }, (ctx, args) =>
    txRun(ctx, async (tx) => {
      const p = await proposal(tx, args.id)
      if (['approved', 'posted', 'allocated'].includes(String(p.state)))
        return { ok: true, id: p.id, moveId: p.moveId }
      requireCost(p.state === 'proposed', 'state')
      requireCost(tx.actor && tx.actor !== p.createdBy, 'approver')
      if (p.kind === 'allocation') await checkSourceSnapshot(tx, p.snapshot as Row)
      const lines = rows((p.snapshot as Row).lines),
        moveId = lines.length ? await draft(tx, p) : null
      await tx.db.update(
        'account.ServiceCostProposal',
        { id: p.id },
        { state: moveId ? 'approved' : 'allocated', moveId, approvedBy: tx.actor, approvedAt: now() },
      )
      await audit(tx, p.id, 'approved')
      return { ok: true, id: p.id, moveId }
    }),
  ),
  postServiceCostProposal: spec(
    { id: 'id' },
    (ctx, args) =>
      txRun(ctx, async (tx) => {
        const p = await proposal(tx, args.id)
        if (p.state === 'posted' || p.state === 'allocated') return { ok: true, id: p.id, moveId: p.moveId }
        requireCost(p.state === 'approved' && p.moveId, 'state')
        if (p.kind === 'allocation') await checkSourceSnapshot(tx, p.snapshot as Row)
        else {
          const a = await proposal(tx, p.runId)
          requireCost((await applied(tx, a)) || a.state === 'allocated', 'notApplied')
        }
        const result = await postMoveById(tx, p.moveId, undefined, { inTransaction: true })
        if (result.ok !== true) throw new PostingRefusal(result)
        await tx.db.update('account.ServiceCostProposal', { id: p.id }, { state: 'posted' })
        await audit(tx, p.id, 'posted')
        return { ok: true, id: p.id, moveId: p.moveId }
      }),
    true,
    true,
  ),
  cancelServiceCostProposal: spec({ id: 'id' }, (ctx, args) =>
    txRun(ctx, async (tx) => {
      const p = await proposal(tx, args.id)
      if (p.state === 'cancelled') return { ok: true, id: p.id }
      requireCost(['proposed', 'approved', 'allocated'].includes(String(p.state)), 'state')
      const children = (await tx.db.select('account.ServiceCostProposal', { runId: p.runId })).filter(
        (c) => c.kind === 'recognition' && !['cancelled', 'reversed'].includes(String(c.state)),
      )
      requireCost(p.kind !== 'allocation' || !children.length, 'dependents')
      if (p.moveId) {
        const move = (await tx.db.select('account.Move', { id: p.moveId }))[0]
        requireCost(move?.state === 'draft', 'state')
        await tx.db.update('account.Move', { id: p.moveId }, { state: 'cancel' })
      }
      await tx.db.update('account.ServiceCostProposal', { id: p.id }, { state: 'cancelled' })
      if (p.kind === 'allocation')
        for (const claim of await tx.db.select('account.CostSourceClaim', { runId: p.runId }))
          await tx.db.update('account.CostSourceClaim', { id: claim.id }, { active: false })
      await audit(tx, p.id, 'cancelled')
      return { ok: true, id: p.id }
    }),
  ),
  reverseServiceCostProposal: spec(
    { id: 'id', accountingDate: 'date' },
    (ctx, args) =>
      txRun(ctx, async (tx) => {
        const p = await proposal(tx, args.id)
        if (p.state === 'reversed') return { ok: true, id: p.id, moveId: p.reversalMoveId }
        requireCost(
          p.state === 'posted' &&
            isDateText(args.accountingDate) &&
            String(args.accountingDate) >= String(p.accountingDate),
          'state',
        )
        const children = (await tx.db.select('account.ServiceCostProposal', { runId: p.runId })).filter(
          (c) => c.kind === 'recognition' && !['cancelled', 'reversed'].includes(String(c.state)),
        )
        requireCost(p.kind !== 'allocation' || !children.length, 'dependents')
        const id = await draft(tx, { ...p, accountingDate: args.accountingDate }, true)
        const result = await postMoveById(tx, id, undefined, { inTransaction: true })
        if (result.ok !== true) throw new PostingRefusal(result)
        await tx.db.update(
          'account.Move',
          { id: p.moveId },
          { reversedById: id, reversalStatus: 'completed' },
        )
        await tx.db.update(
          'account.ServiceCostProposal',
          { id: p.id },
          { state: 'reversed', reversalMoveId: id },
        )
        if (p.kind === 'allocation')
          for (const claim of await tx.db.select('account.CostSourceClaim', { runId: p.runId }))
            await tx.db.update('account.CostSourceClaim', { id: claim.id }, { active: false })
        await audit(tx, p.id, 'reversed')
        return { ok: true, id: p.id, moveId: id }
      }),
    true,
    true,
  ),
  serviceCostWorkspace: spec(
    { runId: 'id?' },
    async (ctx, args) => {
      const proposals = await ctx.db.select('account.ServiceCostProposal')
      const runs = proposals
        .filter((p) => p.kind === 'allocation')
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .slice(0, 100)
      const { currency } = await ledgerOf(ctx)
      if (!args.runId) return { runs, currency }
      const selected = proposals.find((p) => p.id === args.runId && p.kind === 'allocation')
      if (!selected) return { runs }
      const snapshot = await runSnapshot(ctx, selected.runId)
      const related = proposals.filter((p) => p.runId === selected.runId),
        { scale } = await ledgerOf(ctx)
      const results = rows(snapshot.results).map((r) => {
        const recognized = related
          .filter((p) => p.kind === 'recognition' && p.state === 'posted')
          .reduce(
            (n, p) =>
              n +
              rows((p.snapshot as Row).recognized)
                .filter((v) => v.objectId === r.objectId)
                .reduce((s, v) => s + moneyMinor(v.amount, scale), 0n),
            0n,
          )
        return {
          ...r,
          recognized: minorText(recognized, scale),
          remaining: minorText(moneyMinor(r.total, scale) - recognized, scale),
        }
      })
      return { runs, currency, selected, snapshot, results, proposals: related }
    },
    false,
  ),
}
class PostingRefusal extends Error {
  readonly result: Row
  constructor(result: Row) {
    super('posting refused')
    this.result = result
  }
}
// A ledger refusal must abort the caller-owned transaction, then retain its translated reason.
for (const fn of Object.values(serviceCostingFunctions)) {
  const handler = fn.handler
  fn.handler = async (ctx, args) => {
    try {
      return await handler(ctx, args)
    } catch (e) {
      if (e instanceof PostingRefusal) return e.result
      throw e
    }
  }
}
