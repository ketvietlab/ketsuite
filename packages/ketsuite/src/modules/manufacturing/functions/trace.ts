import { defineFn } from '@ketvietlab/ketjs'
import type { Ctx, FnSpec, Row } from '@ketvietlab/ketjs'

import { type InputRow, exact, ours, TRACE_EFFECTS } from './shared.ts'

export const traceLotHandler = async (ctx: Ctx, args: InputRow) => {
  const [links, productions, lots, locations, checks] = await Promise.all([
    ours(ctx, 'manufacturing.ProductionMove'),
    ours(ctx, 'manufacturing.Production'),
    ours(ctx, 'stock.Lot'),
    ours(ctx, 'stock.Location'),
    ours(ctx, 'manufacturing.QualityCheck', { lotId: args.lotId }),
  ])
  const linesOf = async (lotId: string) =>
    (await ours(ctx, 'stock.MoveLine', { lotId })).filter((line) => Number(line.quantity) > 0)
  const doneMove = async (moveId: unknown) => {
    const move = (await ours(ctx, 'stock.Move', { id: moveId }))[0]
    return move?.state === 'done' ? move : null
  }
  const linkOf = new Map(links.map((link) => [String(link.moveId), link]))
  const lotName = (id: unknown) => String(lots.find((lot) => lot.id === id)?.name ?? id)
  const orderName = (id: unknown) => String(productions.find((row) => row.id === id)?.name ?? id)
  // The orders whose finished lines carry a lot, and those whose recorded use does.
  const making = (kind: string) => ['output', 'finished'].includes(kind)
  const using = (kind: string) => ['consumed', 'component'].includes(kind)
  const ordersOf = async (lotId: string, wanted: (kind: string) => boolean) => {
    const found = new Map<string, number>()
    for (const line of await linesOf(lotId)) {
      const link = linkOf.get(String(line.moveId))
      if (!link || !wanted(String(link.kind)) || !(await doneMove(line.moveId))) continue
      found.set(
        String(link.productionId),
        (found.get(String(link.productionId)) ?? 0) + Number(line.quantity),
      )
    }
    return found
  }
  const lotsOf = async (productionId: string, wanted: (kind: string) => boolean) => {
    const found = new Map<string, Row>()
    for (const link of links.filter((row) => row.productionId === productionId && wanted(String(row.kind)))) {
      if (!(await doneMove(link.moveId))) continue
      for (const line of await ours(ctx, 'stock.MoveLine', { moveId: link.moveId })) {
        if (!line.lotId || !(Number(line.quantity) > 0)) continue
        const kept = found.get(String(line.lotId))
        found.set(String(line.lotId), {
          lotId: line.lotId,
          lotName: lotName(line.lotId),
          productId: line.productId,
          quantity: exact(Number(kept?.quantity ?? 0) + Number(line.quantity)),
        })
      }
    }
    return [...found.values()]
  }
  const madeBy = []
  for (const [productionId] of await ordersOf(String(args.lotId), making))
    madeBy.push({
      productionId,
      productionName: orderName(productionId),
      used: await lotsOf(productionId, using),
    })
  const usedIn = []
  for (const [productionId, quantity] of await ordersOf(String(args.lotId), using))
    usedIn.push({
      productionId,
      productionName: orderName(productionId),
      quantity: exact(quantity),
      made: await lotsOf(productionId, making),
    })
  // The lot itself, what was made from it, and what was made from that.
  const reach: Array<{ lotId: string; level: number }> = [{ lotId: String(args.lotId), level: 0 }]
  for (let index = 0; index < reach.length; index++) {
    const { lotId, level } = reach[index]!
    if (level >= 2) continue
    for (const [productionId] of await ordersOf(lotId, using))
      for (const made of await lotsOf(productionId, making))
        if (!reach.some((entry) => entry.lotId === made.lotId))
          reach.push({ lotId: String(made.lotId), level: level + 1 })
  }
  const customer = new Set(locations.filter((row) => row.usage === 'customer').map((row) => String(row.id)))
  const received = []
  for (const { lotId, level } of reach)
    for (const line of await linesOf(lotId)) {
      if (!customer.has(String(line.locationDestId)) || !(await doneMove(line.moveId))) continue
      const picking = line.pickingId
        ? (await ours(ctx, 'stock.Picking', { id: line.pickingId }))[0]
        : undefined
      const partner = picking?.partnerId
        ? (await ctx.db.select('partner.Partner', { id: picking.partnerId }))[0]
        : undefined
      received.push({
        lotId,
        lotName: lotName(lotId),
        level,
        productId: line.productId,
        quantity: exact(Number(line.quantity)),
        pickingId: picking?.id ?? null,
        pickingName: picking?.name ?? null,
        date: picking?.dateDone ?? null,
        partnerId: picking?.partnerId ?? null,
        partnerName: partner?.name ?? null,
      })
    }
  return {
    checks: checks.map((check) => ({ ...check, productionName: orderName(check.productionId) })),
    madeBy,
    usedIn,
    received,
  }
}

export const traceFunctions: Record<string, FnSpec> = {
  /**
   * Where a lot came from and went through production: the orders that made it and the lots they
   * used, the orders that used it and the lots they made, and the customers who received the lot or
   * goods made from it, two levels of production down. Only transfers to a customer location count
   * as received; issues to production do not.
   */
  traceLot: defineFn({
    input: { lotId: 'id' },
    effects: TRACE_EFFECTS,
    agent: true,
    handler: traceLotHandler,
  }),
}
