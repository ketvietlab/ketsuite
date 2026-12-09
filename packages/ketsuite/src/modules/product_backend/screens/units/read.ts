// The paged list read: filter, count, group and slice the company's units. The domain
// (../../units.ts) holds the rows and the page; this adds the list's address and the links.

import type { Ctx, Row } from '@ketvietlab/ketjs'
import { recordModalHref } from '../../../../ui/record-islands.tsx'
import { readUnitUsage, unitAnswer, unitRowsOf } from '../../units.ts'
import { UNIT_KIND, UNIT_PATH } from './paths.ts'
import { unitHref, unitQuery } from './query.ts'
import type { UnitListAnswer } from './types.ts'

export const UNIT_READ_EFFECTS = ['read:uom.Unit', 'read:product.Template', 'read:product.TemplateUom']

export async function readUnitList(ctx: Ctx, args: Row): Promise<UnitListAnswer> {
  const requested = new URL(
    typeof args.href === 'string' && args.href ? args.href : UNIT_PATH,
    'http://ket.local',
  )
  // A caller that names the parts (not the address) reads the same list.
  for (const key of ['q', 'status', 'kind'])
    if (typeof args[key] === 'string') requested.searchParams.set(key, args[key])
  if (args.page != null) requested.searchParams.set('page', String(args.page))
  const asked = unitQuery(requested, Number(args.pageSize) || undefined)
  const answer = unitAnswer(unitRowsOf(await ctx.db.select('uom.Unit'), await readUnitUsage(ctx)), asked)
  const href = unitHref(asked.href, { page: answer.page > 1 ? String(answer.page) : null })
  return {
    query: { ...asked, page: answer.page, href },
    total: answer.total,
    page: answer.page,
    pages: answer.pages,
    counts: answer.counts,
    isEmpty: answer.isEmpty,
    rows: answer.rows.map((row) => ({
      ...row,
      editHref: recordModalHref(href, { kind: UNIT_KIND, id: row.id }),
    })),
    ...(answer.page > 1
      ? { previous: unitHref(href, { page: answer.page > 2 ? String(answer.page - 1) : null }) }
      : {}),
    ...(answer.page < answer.pages ? { next: unitHref(href, { page: String(answer.page + 1) }) } : {}),
  }
}

export function searchUnitsHandler(ctx: Ctx, args: Row) {
  return readUnitList(ctx, args)
}
