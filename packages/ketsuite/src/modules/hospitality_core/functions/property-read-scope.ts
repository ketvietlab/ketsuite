import { eq, from, inArray } from '@ketvietlab/ketjs'
import type { Col, Ctx, Expr } from '@ketvietlab/ketjs'

/** Apply before counting, ordering, paging or preloading any property-owned rows. */
export async function propertyReadScope(ctx: Ctx, column: Col, selected?: unknown): Promise<Expr> {
  if (!ctx.scope.company) return inArray(column, [])
  const P = ctx.table('hospitality_core.Property')
  let query = from(P).select(P.id).where(eq(P.companyId, ctx.scope.company))
  if (selected) query = query.where(eq(P.id, selected))
  if (ctx.scope.branches) query = query.where(inArray(P.branchId, ctx.scope.branches))
  const properties = await ctx.db.all(query)
  return inArray(
    column,
    properties.map((property) => property.id),
  )
}

/** Stay children have no property column of their own; resolve the owning stay first. */
export async function stayReadScope(ctx: Ctx, column: Col, selected?: unknown): Promise<Expr> {
  const S = ctx.table('hospitality_core.Stay')
  let query = from(S)
    .select(S.id)
    .where(await propertyReadScope(ctx, S.propertyId))
  if (selected) query = query.where(eq(S.id, selected))
  return inArray(
    column,
    (await ctx.db.all(query)).map((stay) => stay.id),
  )
}
