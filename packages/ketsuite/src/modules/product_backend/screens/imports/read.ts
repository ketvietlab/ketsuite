// The paged list read: filter, count and slice the import receipts into one answer.

import { from, inArray } from '@ketvietlab/ketjs'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { readProductImports } from '../../../product/import/history.ts'
import { recordModalHref } from '../../../../ui/record-islands.tsx'
import { importTimezone, importPermissions } from './access.ts'
import { IMPORT_PATH, IMPORT_KIND } from './paths.ts'
import { importQuery, importHref } from './query.ts'
import type { ImportAnswer, ImportRow } from './types.ts'

export async function readImports(ctx: Ctx, args: Row): Promise<ImportAnswer> {
  const requested = new URL(String(args.href ?? IMPORT_PATH), 'http://ket.local')
  if (typeof args.q === 'string') requested.searchParams.set('q', args.q)
  if (args.page != null) requested.searchParams.set('page', String(args.page))
  const query = importQuery(requested, Number(args.pageSize) || undefined)
  const allowed = await importPermissions(ctx)
  const url = new URL(query.href, 'http://ket.local')
  const result = allowed.read
    ? await readProductImports(ctx, {
        q: query.q,
        templateId: url.searchParams.get('templateId'),
        page: query.page,
        limit: query.pageSize,
      })
    : { rows: [], total: 0, page: 1, pages: 1 }
  const { rows, page, pages } = result
  const U = ctx.table('user.User')
  const people = rows.length
    ? await ctx.db.all(
        from(U)
          .select(U.id!, U.name!)
          .where(inArray(U.id!, [...new Set(rows.map((row) => row.actor))])),
      )
    : []
  const timezone = await importTimezone(ctx)
  const visible: ImportRow[] = rows.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    actorName: String(people.find((person) => person.id === row.actor)?.name ?? row.actor),
    occurredAt: String(row.occurredAt),
    timezone,
    rowCount: row.rowCount,
    createdCount: row.createdCount,
    changedCount: row.changedCount,
    variantCount: row.variantCount,
    editHref: recordModalHref(url, { kind: IMPORT_KIND, id: String(row.id) }),
  }))
  return {
    query: { ...query, page },
    rows: visible,
    total: result.total,
    page,
    pages,
    counts: {},
    previous: page > 1 ? importHref(query.href, { page: String(page - 1) }) : undefined,
    next: page < pages ? importHref(query.href, { page: String(page + 1) }) : undefined,
  }
}
/** The public list and catalogue search share this read service. */
export function searchImportsHandler(ctx: Ctx, args: Row) {
  return readImports(ctx, args)
}
