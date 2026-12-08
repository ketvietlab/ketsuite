import { defineFn } from '@ketvietlab/ketjs'
import type { Ctx, FnSpec, Row } from '@ketvietlab/ketjs'

import {
  type InputRow,
  clean,
  issue,
  invalid,
  WORK_CENTER_CODE,
  setWorkCenterActive,
  ours,
} from './shared.ts'

export const listWorkCentersHandler = async (ctx: Ctx, args: InputRow) =>
  (await ours(ctx, 'manufacturing.WorkCenter'))
    .filter((row) => args.includeArchived === true || row.active !== false)
    .sort((a, b) => String(a.code).localeCompare(String(b.code)))

export const getWorkCenterHandler = async (ctx: Ctx, args: InputRow) => {
  const center = (await ours(ctx, 'manufacturing.WorkCenter', { id: args.id }))[0]
  if (!center) return null
  const open = (await ours(ctx, 'manufacturing.WorkOrder', { workCenterId: center.id })).filter(
    (row) => !['done', 'cancel'].includes(String(row.state)),
  )
  const productions = new Map<string, Row>()
  for (const id of new Set(open.map((row) => String(row.productionId)))) {
    const production = (await ours(ctx, 'manufacturing.Production', { id }))[0]
    if (production) productions.set(id, production)
  }
  const RUNNING = ['in_progress', 'paused', 'ready', 'pending']
  const rank = (state: unknown) => {
    const index = RUNNING.indexOf(String(state))
    return index === -1 ? RUNNING.length : index
  }
  const queue = open
    .map((row) => {
      const production = productions.get(String(row.productionId))
      return {
        id: row.id,
        name: row.name,
        state: row.state,
        sequence: row.sequence,
        durationExpected: row.durationExpected,
        productionId: row.productionId,
        productionName: production?.name ?? null,
        scheduledStart: production?.scheduledStart ?? null,
      }
    })
    .sort(
      (a, b) =>
        rank(a.state) - rank(b.state) ||
        String(a.scheduledStart ?? '').localeCompare(String(b.scheduledStart ?? '')) ||
        Number(a.sequence) - Number(b.sequence),
    )
  return { ...center, queue }
}

export const saveWorkCenterHandler = async (ctx: Ctx, args: InputRow) => {
  const id = String(args.id)
  const code = clean(args.code).toUpperCase()
  const name = clean(args.name)
  if (!code || !name) return invalid(issue(!code ? 'code' : 'name', 'manufacturing.error.required'))
  // A short code people say and print on the floor: letters, digits and dashes.
  if (!WORK_CENTER_CODE.test(code)) return invalid(issue('code', 'manufacturing.error.codeInvalid'))
  if ((await ours(ctx, 'manufacturing.WorkCenter', { code })).some((row) => String(row.id) !== id))
    return invalid(issue('code', 'manufacturing.error.codeTaken'))
  const capacity = Number(args.capacity ?? 1)
  const efficiency = Number(args.timeEfficiency ?? 100)
  if (!(capacity > 0) || !Number.isFinite(capacity))
    return invalid(issue('capacity', 'manufacturing.error.capacityInvalid'))
  if (!(efficiency > 0) || !Number.isFinite(efficiency))
    return invalid(issue('timeEfficiency', 'manufacturing.error.invalid'))
  // An hour is costed in whole currency units, never below zero.
  const cost = Number(args.costPerHour ?? 0)
  if (!Number.isInteger(cost) || cost < 0)
    return invalid(issue('costPerHour', 'manufacturing.error.moneyInvalid'))
  const existing = (await ours(ctx, 'manufacturing.WorkCenter', { id }))[0]
  const values = {
    code,
    name,
    skill: args.skill === undefined ? (existing?.skill ?? null) : clean(args.skill) || null,
    capacity: String(capacity),
    timeEfficiency: String(efficiency),
    costPerHour: String(cost),
    active: args.active ?? existing?.active ?? true,
  }
  if (existing) await ctx.db.update('manufacturing.WorkCenter', { id }, values)
  else await ctx.db.insert('manufacturing.WorkCenter', { id, ...values })
  return { ok: true, id }
}

export const archiveWorkCenterHandler = (ctx: Ctx, args: InputRow) => setWorkCenterActive(ctx, args.id, false)

export const restoreWorkCenterHandler = (ctx: Ctx, args: InputRow) => setWorkCenterActive(ctx, args.id, true)

export const workCenterFunctions: Record<string, FnSpec> = {
  listWorkCenters: defineFn({
    input: { includeArchived: 'bool?' },
    output: {
      id: 'id',
      code: 'text',
      name: 'text',
      skill: 'text?',
      capacity: 'decimal',
      timeEfficiency: 'decimal',
      costPerHour: 'decimal',
      active: 'bool',
    },
    effects: ['read:manufacturing.WorkCenter'],
    agent: true,
    handler: listWorkCentersHandler,
  }),
  /** One work center with the work orders waiting at it, soonest in the queue first. */
  getWorkCenter: defineFn({
    input: { id: 'id' },
    effects: [
      'read:manufacturing.WorkCenter',
      'read:manufacturing.WorkOrder',
      'read:manufacturing.Production',
    ],
    agent: true,
    handler: getWorkCenterHandler,
  }),
  saveWorkCenter: defineFn({
    input: {
      id: 'id',
      code: 'text',
      name: 'text',
      skill: 'text?',
      capacity: 'decimal?',
      timeEfficiency: 'decimal?',
      costPerHour: 'decimal?',
      active: 'bool?',
    },
    output: { ok: 'bool', id: 'id?', errors: 'json?' },
    effects: ['read:manufacturing.WorkCenter', 'write:manufacturing.WorkCenter'],
    idempotent: true,
    agent: true,
    handler: saveWorkCenterHandler,
  }),
  /** Archived, a work center stays on the operations that name it but takes no new ones. */
  archiveWorkCenter: defineFn({
    input: { id: 'id' },
    output: { ok: 'bool', id: 'id?', errors: 'json?' },
    effects: ['read:manufacturing.WorkCenter', 'write:manufacturing.WorkCenter'],
    idempotent: true,
    agent: true,
    handler: archiveWorkCenterHandler,
  }),
  restoreWorkCenter: defineFn({
    input: { id: 'id' },
    output: { ok: 'bool', id: 'id?', errors: 'json?' },
    effects: ['read:manufacturing.WorkCenter', 'write:manufacturing.WorkCenter'],
    idempotent: true,
    agent: true,
    handler: restoreWorkCenterHandler,
  }),
}
