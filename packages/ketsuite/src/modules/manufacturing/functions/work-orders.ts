import { and, defineFn, deleteFrom, eq } from '@ketvietlab/ketjs'
import type { Ctx, FnSpec, Row } from '@ketvietlab/ketjs'
import { AUTHORIZATION_READ_EFFECTS } from '../../user/authorization.ts'

import {
  type InputRow,
  now,
  clean,
  issue,
  invalid,
  exact,
  company,
  ours,
  transition,
  OPERATOR_LEVEL,
  LOG_EFFECTS,
  typedMinutes,
  openRun,
  closeRun,
  handOver,
  skilledFor,
  operatorCandidates,
} from './shared.ts'

export const startWorkOrderHandler = async (ctx: Ctx, args: InputRow) => {
  const row = (await ours(ctx, 'manufacturing.WorkOrder', { id: args.id }))[0]
  if (!row) return invalid(issue('id', 'manufacturing.error.missing'))
  if (row.state === 'in_progress') return { ok: true, id: row.id, version: row.version }
  const previous = (await ours(ctx, 'manufacturing.WorkOrder', { productionId: row.productionId })).filter(
    (work) => Number(work.sequence) < Number(row.sequence),
  )
  if (previous.some((work) => work.state !== 'done'))
    return invalid(issue('state', 'manufacturing.error.state'))
  const changed = await transition(
    ctx,
    'manufacturing.WorkOrder',
    row,
    Number(args.version),
    ['ready', 'paused'],
    {
      state: 'in_progress',
      startedAt: row.startedAt ?? now(),
      operatorId: row.operatorId ?? ctx.actor ?? null,
    },
  )
  if (!changed) return invalid(issue('version', 'manufacturing.error.version'))
  await openRun(ctx, row, row.operatorId ?? ctx.actor ?? null)
  const production = (await ours(ctx, 'manufacturing.Production', { id: row.productionId }))[0]
  if (production?.state === 'confirmed')
    await ctx.db.update(
      'manufacturing.Production',
      { id: production.id },
      {
        state: 'in_progress',
        startedAt: production.startedAt ?? now(),
        version: Number(production.version) + 1,
      },
    )
  return { ok: true, id: row.id, version: Number(args.version) + 1 }
}

export const pauseWorkOrderHandler = async (ctx: Ctx, args: InputRow) => {
  const row = (await ours(ctx, 'manufacturing.WorkOrder', { id: args.id }))[0]
  if (!row) return invalid(issue('id', 'manufacturing.error.missing'))
  if (row.state === 'paused') return { ok: true, id: row.id, version: row.version }
  const minutes = typedMinutes(args.minutes)
  if (minutes === 'invalid') return invalid(issue('minutes', 'manufacturing.error.minutesInvalid'))
  if (row.state !== 'in_progress') return invalid(issue('state', 'manufacturing.error.state'))
  const total = await closeRun(ctx, row, minutes)
  const changed = await transition(ctx, 'manufacturing.WorkOrder', row, Number(args.version), 'in_progress', {
    state: 'paused',
    durationActual: total,
    startedAt: null,
  })
  return changed
    ? { ok: true, id: row.id, version: Number(args.version) + 1 }
    : invalid(issue('version', 'manufacturing.error.version'))
}

export const listWorkOrdersHandler = async (ctx: Ctx, args: InputRow) => {
  const where: InputRow = {}
  if (args.state) where.state = args.state
  if (args.workCenterId) where.workCenterId = args.workCenterId
  if (args.operatorId) where.operatorId = args.operatorId
  const [works, productions, centers, skills] = await Promise.all([
    ours(ctx, 'manufacturing.WorkOrder', where),
    ours(ctx, 'manufacturing.Production'),
    ours(ctx, 'manufacturing.WorkCenter'),
    ours(ctx, 'manufacturing.OperatorSkill'),
  ])
  const orders = new Map(productions.map((row) => [String(row.id), row]))
  const centerOf = new Map(centers.map((row) => [String(row.id), row]))
  const names = new Map(skills.map((row) => [String(row.userId), String(row.name)]))
  const rank = ['in_progress', 'paused', 'ready', 'pending', 'done', 'cancelled']
  return works
    .filter((work) => {
      const order = orders.get(String(work.productionId))
      return order && order.state !== 'draft' && (order.state !== 'cancelled' || work.state === 'done')
    })
    .map((work): Row => {
      const order = orders.get(String(work.productionId))!
      return {
        ...work,
        productionName: order.name,
        productionState: order.state,
        priority: order.priority ?? 0,
        scheduledStart: order.scheduledStart,
        workCenterName: centerOf.get(String(work.workCenterId))?.name ?? null,
        skill: centerOf.get(String(work.workCenterId))?.skill ?? null,
        operatorName: work.operatorId
          ? (names.get(String(work.operatorId)) ?? String(work.operatorId))
          : null,
      }
    })
    .sort(
      (a, b) =>
        rank.indexOf(String(a.state)) - rank.indexOf(String(b.state)) ||
        Number(b.priority) - Number(a.priority) ||
        String(a.scheduledStart ?? '').localeCompare(String(b.scheduledStart ?? '')) ||
        String(a.productionName).localeCompare(String(b.productionName)) ||
        Number(a.sequence) - Number(b.sequence),
    )
}

export const getWorkOrderHandler = async (ctx: Ctx, args: InputRow) => {
  const work = (await ours(ctx, 'manufacturing.WorkOrder', { id: args.id }))[0]
  if (!work) return null
  const order = (await ours(ctx, 'manufacturing.Production', { id: work.productionId }))[0]
  const center = (await ours(ctx, 'manufacturing.WorkCenter', { id: work.workCenterId }))[0]
  const skills = await ours(ctx, 'manufacturing.OperatorSkill')
  const names = new Map(skills.map((row) => [String(row.userId), String(row.name)]))
  const operators = center?.skill
    ? skills
        .filter((row) => row.skill === center.skill && Number(row.level) >= OPERATOR_LEVEL)
        .map((row) => ({ id: row.userId, name: row.name, level: row.level }))
    : [...names].map(([id, name]) => ({ id, name, level: null }))
  return {
    ...work,
    productionName: order?.name ?? null,
    productionState: order?.state ?? null,
    workCenterName: center?.name ?? null,
    skill: center?.skill ?? null,
    operatorName: work.operatorId ? (names.get(String(work.operatorId)) ?? String(work.operatorId)) : null,
    operators: operators.sort((a, b) => String(a.name).localeCompare(String(b.name))),
    runs: (await ours(ctx, 'manufacturing.WorkTimeLog', { workOrderId: work.id }))
      .sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true }))
      .map((run) => ({
        ...run,
        operatorName: run.operatorId ? (names.get(String(run.operatorId)) ?? run.operatorId) : null,
      })),
    // The last operation books the finished goods from its own page.
    last: !(await ours(ctx, 'manufacturing.WorkOrder', { productionId: work.productionId })).some(
      (other) => Number(other.sequence) > Number(work.sequence),
    ),
    productQty: order?.productQty ?? null,
    quantityProduced: order?.quantityProduced ?? null,
  }
}

export const assignWorkOrderHandler = async (ctx: Ctx, args: InputRow) => {
  const row = (await ours(ctx, 'manufacturing.WorkOrder', { id: args.id }))[0]
  if (!row) return invalid(issue('id', 'manufacturing.error.missing'))
  if (['done', 'cancelled'].includes(String(row.state)))
    return invalid(issue('state', 'manufacturing.error.state'))
  const operatorId = clean(args.operatorId) || null
  const center = (await ours(ctx, 'manufacturing.WorkCenter', { id: row.workCenterId }))[0]
  if (operatorId && !(await skilledFor(ctx, center, operatorId)))
    return invalid(issue('operatorId', 'manufacturing.error.operatorSkill'))
  const handover = await handOver(ctx, row, operatorId, args.minutes)
  if (handover) return handover
  const changed = await ctx.db.compareAndSet(
    'manufacturing.WorkOrder',
    { id: row.id },
    { version: Number(args.version) },
    { operatorId, version: Number(args.version) + 1 },
  )
  if (!('dryRun' in changed) && !changed.matched)
    return invalid(issue('version', 'manufacturing.error.version'))
  return { ok: true, id: row.id, version: Number(args.version) + 1 }
}

export const takeWorkOrderHandler = async (ctx: Ctx, args: InputRow) => {
  const row = (await ours(ctx, 'manufacturing.WorkOrder', { id: args.id }))[0]
  if (!row) return invalid(issue('id', 'manufacturing.error.missing'))
  if (!ctx.actor) return invalid(issue('operatorId', 'manufacturing.error.invalid'))
  if (row.operatorId === ctx.actor) return { ok: true, id: row.id, version: row.version }
  if (['done', 'cancelled'].includes(String(row.state)))
    return invalid(issue('state', 'manufacturing.error.state'))
  const center = (await ours(ctx, 'manufacturing.WorkCenter', { id: row.workCenterId }))[0]
  if (!(await skilledFor(ctx, center, ctx.actor)))
    return invalid(issue('operatorId', 'manufacturing.error.operatorSkill'))
  const handover = await handOver(ctx, row, ctx.actor, args.minutes)
  if (handover) return handover
  const changed = await ctx.db.compareAndSet(
    'manufacturing.WorkOrder',
    { id: row.id },
    { version: Number(args.version) },
    { operatorId: ctx.actor, version: Number(args.version) + 1 },
  )
  if (!('dryRun' in changed) && !changed.matched)
    return invalid(issue('version', 'manufacturing.error.version'))
  return { ok: true, id: row.id, version: Number(args.version) + 1 }
}

export const saveOperatorSkillHandler = async (ctx: Ctx, args: InputRow) => {
  const level = Number(args.level)
  if (!Number.isInteger(level) || level < 0 || level > 5)
    return invalid(issue('level', 'manufacturing.error.invalid'))
  const skill = clean(args.skill)
  const name = clean(args.name)
  if (!skill) return invalid(issue('skill', 'manufacturing.error.invalid'))
  const id = `${company(ctx)}:skill:${String(args.userId)}:${skill}`
  const existing = (await ours(ctx, 'manufacturing.OperatorSkill', { id }))[0]
  if (level === 0 && !existing) return { ok: true, id }
  if (!name) return invalid(issue('name', 'manufacturing.error.invalid'))
  const values = { name, level, lead: Boolean(args.lead) }
  if (existing) await ctx.db.update('manufacturing.OperatorSkill', { id }, values)
  else await ctx.db.insert('manufacturing.OperatorSkill', { id, userId: args.userId, skill, ...values })
  return { ok: true, id }
}

export const listOperatorCandidatesHandler = async (ctx: Ctx) => operatorCandidates(ctx)

export const saveOperatorSkillsHandler = async (ctx: Ctx, args: InputRow) => {
  const rows = Array.isArray(args.rows) ? (args.rows as Row[]) : null
  const removed = args.removed == null ? [] : Array.isArray(args.removed) ? args.removed.map(String) : null
  if (!rows || !removed || rows.length + removed.length > 500)
    return invalid(issue('rows', 'manufacturing.error.invalid'))
  const people = new Map((await operatorCandidates(ctx)).map((person) => [person.id, person.name]))
  const skills = new Set(
    (await ours(ctx, 'manufacturing.WorkCenter'))
      .filter((center) => center.active !== false && clean(center.skill))
      .map((center) => clean(center.skill)),
  )
  const held = new Map((await ours(ctx, 'manufacturing.OperatorSkill')).map((row) => [String(row.id), row]))
  const errors: Array<{ field: string; code: string; params?: Row }> = []
  const seen = new Set<string>()
  const writes: Array<{
    id: string
    userId: string
    skill: string
    name: string
    level: number
    lead: boolean
  }> = []
  for (const [index, row] of rows.entries()) {
    const at = { row: String(index + 1) }
    const userId = clean(row?.userId)
    const skill = clean(row?.skill)
    const level = Number(row?.level)
    const id = `${company(ctx)}:skill:${userId}:${skill}`
    const kept = held.get(id)
    // A person who left keeps the rows already saved for them, never a new one.
    if (!people.has(userId) && !kept)
      errors.push({ ...issue('rows', 'manufacturing.error.skillPerson'), params: at })
    else if (!skills.has(skill) && !kept)
      errors.push({ ...issue('rows', 'manufacturing.error.skillUnknown'), params: at })
    else if (!Number.isInteger(level) || level < 0 || level > 5)
      errors.push({ ...issue('rows', 'manufacturing.error.skillLevel'), params: at })
    else if (seen.has(id)) errors.push({ ...issue('rows', 'manufacturing.error.skillDuplicate'), params: at })
    else {
      seen.add(id)
      writes.push({
        id,
        userId,
        skill,
        name: people.get(userId) ?? String(kept?.name ?? userId),
        level,
        lead: row?.lead === true || row?.lead === 'true',
      })
    }
  }
  for (const id of removed) if (!held.has(id)) errors.push(issue('removed', 'manufacturing.error.missing'))
  if (errors.length) return { ok: false, errors }
  await ctx.tx(async (tx) => {
    const S = tx.table('manufacturing.OperatorSkill')
    for (const id of removed)
      if (!seen.has(id)) await tx.db.del(deleteFrom(S).where(and(eq(S.id, id), eq(S.companyId, company(tx)))))
    for (const { id, userId, skill, ...values } of writes) {
      const kept = held.get(id)
      if (!kept) await tx.db.insert('manufacturing.OperatorSkill', { id, userId, skill, ...values })
      else if (
        kept.name !== values.name ||
        Number(kept.level) !== values.level ||
        Boolean(kept.lead) !== values.lead
      )
        await tx.db.update('manufacturing.OperatorSkill', { id }, values)
    }
  })
  return { ok: true }
}

export const listOperatorSkillsHandler = async (ctx: Ctx, args: InputRow) =>
  ours(ctx, 'manufacturing.OperatorSkill', args.skill ? { skill: args.skill } : {})

export const finishWorkOrderHandler = async (ctx: Ctx, args: InputRow) => {
  const row = (await ours(ctx, 'manufacturing.WorkOrder', { id: args.id }))[0]
  if (!row) return invalid(issue('id', 'manufacturing.error.missing'))
  if (row.state === 'done') return { ok: true, id: row.id, version: row.version }
  const minutes = typedMinutes(args.actualMinutes)
  if (minutes === 'invalid') return invalid(issue('actualMinutes', 'manufacturing.error.minutesInvalid'))
  const loss = clean(args.loss) === '' ? null : Number(args.loss)
  if (loss !== null && !(Number.isFinite(loss) && loss >= 0))
    return invalid(issue('loss', 'manufacturing.error.invalid'))
  if (!['in_progress', 'paused'].includes(String(row.state)))
    return invalid(issue('state', 'manufacturing.error.state'))
  // The minutes close the last run; the operation took what all its runs took.
  const total = await closeRun(ctx, row, minutes)
  const changed = await transition(
    ctx,
    'manufacturing.WorkOrder',
    row,
    Number(args.version),
    ['in_progress', 'paused'],
    {
      state: 'done',
      durationActual: total,
      note: clean(args.note) || null,
      loss: loss === null ? null : exact(loss),
      startedAt: null,
      finishedAt: now(),
    },
  )
  if (!changed) return invalid(issue('version', 'manufacturing.error.version'))
  const next = (await ours(ctx, 'manufacturing.WorkOrder', { productionId: row.productionId }))
    .filter((work) => Number(work.sequence) > Number(row.sequence) && work.state === 'pending')
    .sort((a, b) => Number(a.sequence) - Number(b.sequence))[0]
  if (next) await ctx.db.update('manufacturing.WorkOrder', { id: next.id }, { state: 'ready' })
  return { ok: true, id: row.id, version: Number(args.version) + 1 }
}

export const workOrderFunctions: Record<string, FnSpec> = {
  startWorkOrder: defineFn({
    input: { id: 'id', version: 'int' },
    output: { ok: 'bool', id: 'id?', version: 'int?', errors: 'json?' },
    effects: [
      ...LOG_EFFECTS,
      'read:manufacturing.WorkOrder',
      'write:manufacturing.WorkOrder',
      'read:manufacturing.Production',
      'write:manufacturing.Production',
    ],
    idempotent: true,
    agent: true,
    handler: startWorkOrderHandler,
  }),
  pauseWorkOrder: defineFn({
    /** `minutes` (1–100,000) closes the run with what it took; without it the clock decides. */
    input: { id: 'id', version: 'int', minutes: 'text?' },
    output: { ok: 'bool', id: 'id?', version: 'int?', errors: 'json?' },
    effects: ['read:manufacturing.WorkOrder', 'write:manufacturing.WorkOrder', ...LOG_EFFECTS],
    idempotent: true,
    agent: true,
    handler: pauseWorkOrderHandler,
  }),
  /** The floor's work: open operations first, as a worker takes them, then the finished ones. */
  listWorkOrders: defineFn({
    input: { state: 'text?', workCenterId: 'id?', operatorId: 'id?' },
    effects: [
      'read:manufacturing.WorkOrder',
      'read:manufacturing.Production',
      'read:manufacturing.WorkCenter',
      'read:manufacturing.OperatorSkill',
    ],
    agent: true,
    handler: listWorkOrdersHandler,
  }),
  /** One operation with who may be given it: people skilled enough for its center. */
  getWorkOrder: defineFn({
    input: { id: 'id' },
    effects: [
      'read:manufacturing.WorkOrder',
      'read:manufacturing.Production',
      'read:manufacturing.WorkCenter',
      'read:manufacturing.OperatorSkill',
      'read:manufacturing.WorkTimeLog',
    ],
    agent: true,
    handler: getWorkOrderHandler,
  }),
  /** Give an open operation to someone skilled enough for its center, or take it back (`null`). */
  assignWorkOrder: defineFn({
    /**
     * A running operation changes hands between runs: the current run closes with `minutes` (or
     * the clock) and the new operator's opens.
     */
    input: { id: 'id', version: 'int', operatorId: 'id?', minutes: 'text?' },
    output: { ok: 'bool', id: 'id?', version: 'int?', errors: 'json?' },
    effects: [
      'read:manufacturing.WorkOrder',
      'write:manufacturing.WorkOrder',
      'read:manufacturing.WorkCenter',
      'read:manufacturing.OperatorSkill',
      ...LOG_EFFECTS,
    ],
    idempotent: true,
    agent: true,
    handler: assignWorkOrderHandler,
  }),
  /**
   * Take an operation for oneself: what a worker may do without assigning others. A running
   * operation's current run closes with `minutes` and the taker's opens.
   */
  takeWorkOrder: defineFn({
    input: { id: 'id', version: 'int', minutes: 'text?' },
    output: { ok: 'bool', id: 'id?', version: 'int?', errors: 'json?' },
    effects: [
      'read:manufacturing.WorkOrder',
      'write:manufacturing.WorkOrder',
      'read:manufacturing.WorkCenter',
      'read:manufacturing.OperatorSkill',
      ...LOG_EFFECTS,
    ],
    idempotent: true,
    agent: true,
    handler: takeWorkOrderHandler,
  }),
  /** Record how well someone does a skill; level 0 keeps the person on record without the skill. */
  saveOperatorSkill: defineFn({
    input: { userId: 'id', name: 'text', skill: 'text', level: 'int', lead: 'bool?' },
    output: { ok: 'bool', id: 'id?', errors: 'json?' },
    effects: ['read:manufacturing.OperatorSkill', 'write:manufacturing.OperatorSkill'],
    idempotent: true,
    agent: true,
    handler: saveOperatorSkillHandler,
  }),
  /**
   * The people a skill may be recorded for (#1931): active members of the company who may run the
   * shop floor, by their own name. Without a permission catalogue every member counts.
   */
  listOperatorCandidates: defineFn({
    input: {},
    output: { id: 'id', name: 'text' },
    effects: ['read:user.User', 'read:user.Membership', ...AUTHORIZATION_READ_EFFECTS],
    agent: true,
    handler: listOperatorCandidatesHandler,
  }),
  /**
   * The skills grid saved whole (#1931): every row is a person, a skill some work center needs,
   * a level 0–5 and the lead flag; `removed` names saved rows to delete. The name comes from the
   * user, never from the form. One refusal saves nothing.
   */
  saveOperatorSkills: defineFn({
    input: { rows: 'json', removed: 'json?' },
    output: { ok: 'bool', errors: 'json?' },
    effects: [
      'read:manufacturing.OperatorSkill',
      'write:manufacturing.OperatorSkill',
      'read:manufacturing.WorkCenter',
      'read:user.User',
      'read:user.Membership',
      ...AUTHORIZATION_READ_EFFECTS,
    ],
    idempotent: true,
    handler: saveOperatorSkillsHandler,
  }),
  listOperatorSkills: defineFn({
    input: { skill: 'text?' },
    effects: ['read:manufacturing.OperatorSkill'],
    agent: true,
    handler: listOperatorSkillsHandler,
  }),
  finishWorkOrder: defineFn({
    /**
     * `actualMinutes` (1–100,000) replaces the clocked time when given; the floor types what the
     * work took, since a forgotten pause would otherwise count. `note` says what happened.
     */
    input: { id: 'id', version: 'int', actualMinutes: 'text?', note: 'text?', loss: 'text?' },
    output: { ok: 'bool', id: 'id?', version: 'int?', errors: 'json?' },
    effects: ['read:manufacturing.WorkOrder', 'write:manufacturing.WorkOrder', ...LOG_EFFECTS],
    idempotent: true,
    agent: true,
    handler: finishWorkOrderHandler,
  }),
}
