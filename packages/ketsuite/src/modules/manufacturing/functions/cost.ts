import { defineFn } from '@ketvietlab/ketjs'
import type { Ctx, FnSpec } from '@ketvietlab/ketjs'
import { moneyMinor, scaleFor, share, units } from '../../stock/valuation.ts'
import { minorText } from '../../account/money.ts'

import {
  type InputRow,
  clean,
  issue,
  invalid,
  company,
  ours,
  consumeEffects,
  UNIT,
  costEffects,
  provisionalCost,
  issuedValue,
  varianceOf,
} from './shared.ts'

export const getProductionCostHandler = async (ctx: Ctx, args: InputRow) => {
  const row = (await ours(ctx, 'manufacturing.Production', { id: args.id }))[0]
  if (!row) return null
  const scale = await scaleFor(ctx)
  const company = (await ctx.db.select('company.Company', { id: ctx.scope.company }))[0]
  const issued = await issuedValue(ctx, String(row.id))
  const produced = units(row.quantityProduced ?? 0)
  return {
    id: row.id,
    currency: String(company?.currency ?? 'VND'),
    provisional: await provisionalCost(ctx, row),
    issued: minorText(issued, scale),
    produced: String(row.quantityProduced ?? '0'),
    // Once settled, the actual cost carries the labour the order was charged.
    actual:
      row.state === 'done' && produced > 0n
        ? minorText(share(issued + moneyMinor(row.labourCost ?? 0, scale), UNIT, produced), scale)
        : null,
    labour: row.labourCost ?? null,
    varianceHeld: row.varianceHeld ?? null,
    varianceSold: row.varianceSold ?? null,
  }
}

export const saveCostSettingHandler = async (ctx: Ctx, args: InputRow) => {
  const id = `${company(ctx)}:manufacturing:cost`
  const labourAccountId = clean(args.labourAccountId) || null
  if (
    labourAccountId &&
    (!ctx.manifest.models['account.Account'] ||
      !(await ctx.db.select('account.Account', { id: labourAccountId })).length)
  )
    return invalid(issue('labourAccountId', 'manufacturing.error.invalid'))
  if ((await ours(ctx, 'manufacturing.CostSetting', { id })).length)
    await ctx.db.update('manufacturing.CostSetting', { id }, { labourAccountId })
  else await ctx.db.insert('manufacturing.CostSetting', { id, labourAccountId })
  return { ok: true, id }
}

export const consumptionVarianceHandler = async (ctx: Ctx, args: InputRow) => {
  const orders = (
    await ours(ctx, 'manufacturing.Production', args.productionId ? { id: args.productionId } : {})
  ).filter((row) => ['in_progress', 'to_close', 'done'].includes(String(row.state)))
  const rows = []
  for (const row of orders) rows.push(...(await varianceOf(ctx, row)))
  return rows.sort(
    (a, b) =>
      Number(b.percent ?? 0) - Number(a.percent ?? 0) ||
      String(a.productionName).localeCompare(String(b.productionName)) ||
      Number(b.difference) - Number(a.difference) ||
      String(a.productId).localeCompare(String(b.productId)),
  )
}

export const costFunctions: Record<string, FnSpec> = {
  /**
   * An order's cost per unit: provisional (what batches enter stock at) while it runs, and once
   * done the actual one, what its components were worth when they left over what was made.
   */
  getProductionCost: defineFn({
    input: { id: 'id' },
    output: {
      id: 'id',
      currency: 'text',
      provisional: 'decimal',
      issued: 'decimal',
      produced: 'decimal',
      actual: 'decimal?',
      labour: 'decimal?',
      varianceHeld: 'decimal?',
      varianceSold: 'decimal?',
    },
    effects: costEffects,
    agent: true,
    handler: getProductionCostHandler,
  }),
  /** The labour account closing charges work in progress against. */
  saveCostSetting: defineFn({
    input: { labourAccountId: 'id?' },
    output: { ok: 'bool', id: 'id?', errors: 'json?' },
    effects: ['read:manufacturing.CostSetting', 'write:manufacturing.CostSetting', 'read:account.Account'],
    idempotent: true,
    agent: true,
    handler: saveCostSettingHandler,
  }),
  /**
   * Components used against the BOM on orders running or done, those used past it first, then by
   * how far; an order closed short is held to what it made.
   */
  consumptionVariance: defineFn({
    input: { productionId: 'id?' },
    effects: [...consumeEffects],
    agent: true,
    handler: consumptionVarianceHandler,
  }),
}
