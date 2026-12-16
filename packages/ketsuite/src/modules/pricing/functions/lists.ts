import { defineFn } from '@faifoapp/ketjs'
import type { Ctx } from '@faifoapp/ketjs'

export function listPricelistsHandler(ctx: Ctx) {
  return ctx.db.select('pricing.Pricelist')
}

export const listPricelistsFunctions = {
  listPricelists: defineFn({
    input: {},
    effects: ['read:pricing.Pricelist'],
    agent: true,
    handler: listPricelistsHandler,
  }),
}
