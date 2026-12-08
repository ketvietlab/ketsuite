import type { Ctx } from '@ketvietlab/ketjs'
import { effectiveFunctionKeys } from '../user/authorization.ts'

/** Whether the viewer may see costs, and so margins; product screens show no margin without it. */
export const canSeeMoney = async (ctx: Ctx): Promise<boolean> => {
  if (!ctx.actor) return false
  const allowed = await effectiveFunctionKeys(ctx, ctx.actor)
  return allowed === null || allowed.includes('product.listVariantCosts')
}

/** One decimal place, for percentages. */
export const round1 = (value: number): number => Math.round(value * 10) / 10
