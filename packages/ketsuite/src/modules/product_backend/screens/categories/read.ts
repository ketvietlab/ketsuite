// The paged list read: filter, count, sort and slice the company's categories.
// The public list and catalogue search share it.

import type { Ctx, Row } from '@ketvietlab/ketjs'
import { recordModalHref } from '../../../../ui/record-islands.tsx'
import { fold } from '../../../product/search/text-fold.ts'
import { CATEGORY_KIND, CATEGORY_PATH } from './paths.ts'
import { categoryHref, categoryQuery } from './query.ts'
import type { CategoryAnswer, CategoryRow } from './types.ts'
import { categoryData, text } from './usage.ts'

export { CATEGORY_READ_EFFECTS } from './usage.ts'

export async function readCategories(ctx: Ctx, args: Row): Promise<CategoryAnswer> {
  const requested = new URL(text(args.href) || CATEGORY_PATH, 'http://ket.local')
  if (typeof args.q === 'string') requested.searchParams.set('q', args.q)
  if (args.page != null) requested.searchParams.set('page', String(args.page))
  const query = categoryQuery(requested, Number(args.pageSize) || undefined)
  const url = new URL(query.href, 'http://ket.local'),
    data = await categoryData(ctx)
  const matched = data.categories.filter((row) => fold(data.path(row.id)).includes(fold(query.q)))
  const active = matched.filter((row) => row.active !== false).length
  const counts = { active, archived: matched.length - active, all: matched.length }
  const status = url.searchParams.get('status')
  const visible = matched.filter(
    (row) => status === 'all' || (status === 'archived' ? row.active === false : row.active !== false),
  )
  const direction = url.searchParams.get('dir') === 'desc' ? -1 : 1
  const prepared = visible.map(
    (row): CategoryRow => ({
      id: text(row.id),
      name: text(row.name),
      parentId: row.parentId ? text(row.parentId) : null,
      active: row.active !== false,
      path: data.path(row.id),
      income: data.inherited(row.id, 'incomeAccountId'),
      expense: data.inherited(row.id, 'expenseAccountId'),
      productCount: data.usage(text(row.id)).products,
      editHref: '',
    }),
  )
  prepared.sort(
    (a, b) =>
      direction *
        (url.searchParams.get('sort') === 'products'
          ? a.productCount - b.productCount || a.path.localeCompare(b.path, 'vi')
          : a.path.localeCompare(b.path, 'vi')) || a.id.localeCompare(b.id),
  )
  const pages = Math.max(1, Math.ceil(prepared.length / query.pageSize)),
    page = Math.min(query.page, pages)
  const href = categoryHref(query.href, { page: page > 1 ? String(page) : null })
  return {
    query: { ...query, page, href },
    total: prepared.length,
    page,
    pages,
    counts,
    isEmpty: data.categories.length === 0,
    rows: prepared
      .slice((page - 1) * query.pageSize, page * query.pageSize)
      .map((row) => ({ ...row, editHref: recordModalHref(href, { kind: CATEGORY_KIND, id: row.id }) })),
    ...(page > 1 ? { previous: categoryHref(href, { page: page > 2 ? String(page - 1) : null }) } : {}),
    ...(page < pages ? { next: categoryHref(href, { page: String(page + 1) }) } : {}),
  }
}

/** The public list and catalogue search share this read service. */
export function searchCategoriesHandler(ctx: Ctx, args: Row) {
  return readCategories(ctx, args)
}
