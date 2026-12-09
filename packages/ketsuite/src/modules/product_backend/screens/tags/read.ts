// The paged list read: filter, count, sort and slice the company's tags.
// The public list and the catalogue search share it.

import type { Ctx, Row } from '@ketvietlab/ketjs'
import { recordModalHref } from '../../../../ui/record-islands.tsx'
import { fold } from '../../../product/search/text-fold.ts'
import { TAG_KIND, TAG_PATH } from './paths.ts'
import { tagHref, tagQuery } from './query.ts'
import type { TagAnswer, TagRow } from './types.ts'
import { tagData, text } from './usage.ts'

export { TAG_READ_EFFECTS } from './usage.ts'

export async function readTags(ctx: Ctx, args: Row): Promise<TagAnswer> {
  const requested = new URL(text(args.href) || TAG_PATH, 'http://ket.local')
  if (typeof args.q === 'string') requested.searchParams.set('q', args.q)
  if (args.page != null) requested.searchParams.set('page', String(args.page))
  const query = tagQuery(requested, Number(args.pageSize) || undefined)
  const url = new URL(query.href, 'http://ket.local'),
    data = await tagData(ctx)
  const matched = data.tags.filter((row) => fold(text(row.name)).includes(fold(query.q)))
  const active = matched.filter((row) => row.active !== false).length
  const counts = { active, archived: matched.length - active, all: matched.length }
  const status = url.searchParams.get('status')
  const rows: TagRow[] = matched
    .filter(
      (row) => status === 'all' || (status === 'archived' ? row.active === false : row.active !== false),
    )
    .map((row) => ({
      id: text(row.id),
      name: text(row.name),
      active: row.active !== false,
      productCount: data.usage(text(row.id)).products,
      editHref: '',
    }))
  const direction = url.searchParams.get('dir') === 'desc' ? -1 : 1
  rows.sort(
    (a, b) =>
      direction *
        (url.searchParams.get('sort') === 'products'
          ? a.productCount - b.productCount || a.name.localeCompare(b.name, 'vi')
          : a.name.localeCompare(b.name, 'vi')) || a.id.localeCompare(b.id),
  )
  const pages = Math.max(1, Math.ceil(rows.length / query.pageSize)),
    page = Math.min(query.page, pages)
  const href = tagHref(query.href, { page: page > 1 ? String(page) : null })
  return {
    query: { ...query, page, href },
    total: rows.length,
    page,
    pages,
    counts,
    isEmpty: data.tags.length === 0,
    rows: rows
      .slice((page - 1) * query.pageSize, page * query.pageSize)
      .map((row) => ({ ...row, editHref: recordModalHref(href, { kind: TAG_KIND, id: row.id }) })),
    ...(page > 1 ? { previous: tagHref(href, { page: page > 2 ? String(page - 1) : null }) } : {}),
    ...(page < pages ? { next: tagHref(href, { page: String(page + 1) }) } : {}),
  }
}

export function searchTagsHandler(ctx: Ctx, args: Row) {
  return readTags(ctx, args)
}
