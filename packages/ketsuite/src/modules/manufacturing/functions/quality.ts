import { defineFn } from '@ketvietlab/ketjs'
import type { Ctx, FnSpec, Row } from '@ketvietlab/ketjs'
import { functions as stockFunctions } from '../../stock/functions.ts'
import { criteriaOfCheck, evaluate } from '../quality.ts'

import {
  type InputRow,
  now,
  clean,
  issue,
  invalid,
  exact,
  ours,
  effectsOf,
  QUALITY_EFFECTS,
} from './shared.ts'

export const checkQualityHandler = async (ctx: Ctx, args: InputRow) => {
  const check = (await ours(ctx, 'manufacturing.QualityCheck', { id: args.id }))[0]
  if (!check) return invalid(issue('id', 'manufacturing.error.missing'))
  if (check.state !== 'pending') return invalid(issue('id', 'manufacturing.error.qualityChecked'))
  const production = (await ours(ctx, 'manufacturing.Production', { id: check.productionId }))[0]
  if (production && args.version != null && Number(args.version) !== Number(production.version))
    return invalid(issue('version', 'manufacturing.error.version'))
  const bom = production && (await ours(ctx, 'manufacturing.Bom', { id: production.bomId }))[0]
  const isDefault = !check.templateId
  const criteria = await criteriaOfCheck(ctx, check, bom)
  const posted = new Map<string, string>()
  for (const entry of Array.isArray(args.results) ? (args.results as Row[]) : [])
    posted.set(String(entry?.criterionId), String(entry?.value ?? ''))
  if (isDefault) {
    if (args.ph != null) posted.set('ph', String(args.ph))
    if (args.sensory != null) posted.set('sensory', String(args.sensory))
  }
  const { errors, rows, passed } = evaluate(criteria, posted, isDefault)
  if (errors.length) return { ok: false, errors }
  const lot = (await ours(ctx, 'stock.Lot', { id: check.lotId }))[0]
  if (passed && lot) {
    const released = (await stockFunctions.saveLot!.handler(ctx, {
      id: lot.id,
      productId: lot.productId,
      name: lot.name,
      quarantined: false,
      reason: 'qualityPassed',
    })) as Row
    if (released?.ok === false) return released
  }
  const state = passed ? 'passed' : 'failed'
  const value = (id: string) => rows.find((row) => row.id === id)?.value ?? null
  await ctx.db.update(
    'manufacturing.QualityCheck',
    { id: check.id },
    {
      state,
      ...(isDefault
        ? { ph: value('ph') == null ? null : exact(Number(value('ph'))), sensory: value('sensory') }
        : {}),
      note: clean(args.note) || null,
      checkedBy: ctx.actor ?? null,
      checkedAt: now(),
    },
  )
  for (const [index, { id: criterionId, ...row }] of rows.entries())
    await ctx.db.insertIfAbsent('manufacturing.QualityResult', {
      id: `${String(check.id)}:result:${index + 1}`,
      checkId: check.id,
      sequence: index + 1,
      criterionId,
      ...row,
    })
  const failed = rows.filter((row) => row.passed === false).map((row) => row.name)
  return { ok: true, id: check.id, state, failed }
}

export const listQualityChecksHandler = async (ctx: Ctx, args: InputRow) => {
  const where: InputRow = {}
  if (args.productionId) where.productionId = args.productionId
  if (args.lotId) where.lotId = args.lotId
  const [checks, lots, boms, productions, results] = await Promise.all([
    ours(ctx, 'manufacturing.QualityCheck', where),
    ours(ctx, 'stock.Lot'),
    ours(ctx, 'manufacturing.Bom'),
    ours(ctx, 'manufacturing.Production'),
    ours(ctx, 'manufacturing.QualityResult'),
  ])
  const read = await Promise.all(
    checks.map(async (check) => {
      const production = productions.find((row) => row.id === check.productionId)
      const bom = boms.find((row) => row.id === production?.bomId)
      return {
        ...check,
        productionName: production?.name ?? null,
        lotName: lots.find((lot) => lot.id === check.lotId)?.name ?? null,
        phMin: bom?.phMin ?? null,
        phMax: bom?.phMax ?? null,
        // What a pending check asks for; a checked one keeps what it was checked against.
        criteria: check.state === 'pending' ? await criteriaOfCheck(ctx, check, bom) : [],
        results: results
          .filter((row) => row.checkId === check.id)
          .sort((a, b) => Number(a.sequence) - Number(b.sequence)),
      }
    }),
  )
  return read.sort((a, b) => String(b.lotName).localeCompare(String(a.lotName)))
}

export const qualityFunctions: Record<string, FnSpec> = {
  /**
   * Checks a batch's lot: a pH within its BOM's range and a sensory pass release it from
   * quarantine; anything else keeps it there, the reading recorded, to be scrapped from its page.
   */
  checkQuality: defineFn({
    /**
     * `results` are `{criterionId, value}` per criterion of the check's template (#1947); the default
     * check also takes `ph` and `sensory`, as it always has.
     */
    input: { id: 'id', ph: 'text?', sensory: 'text?', results: 'json?', note: 'text?', version: 'int?' },
    output: { ok: 'bool', id: 'id?', state: 'text?', failed: 'json?', errors: 'json?' },
    effects: [...new Set([...QUALITY_EFFECTS, ...effectsOf(stockFunctions.saveLot)])],
    idempotent: true,
    agent: true,
    handler: checkQualityHandler,
  }),
  /** The quality checks of an order or of a lot, newest batch first. */
  listQualityChecks: defineFn({
    input: { productionId: 'id?', lotId: 'id?' },
    effects: QUALITY_EFFECTS.filter((effect) => effect.startsWith('read:')),
    agent: true,
    handler: listQualityChecksHandler,
  }),
}
