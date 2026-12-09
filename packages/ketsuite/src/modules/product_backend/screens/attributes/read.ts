// The paged list read: filter, count, sort and slice the company's attributes.
// Every reader of the list goes through it; the context and the saves are the domain's.

import type { Ctx, Row } from '@ketvietlab/ketjs'
import { recordModalHref } from '../../../../ui/record-islands.tsx'
import { fold } from '../../../product/search/text-fold.ts'
import { ATTRIBUTE_FILTERS, attributeFilterValues, attributeHref, attributeQuery } from './query.ts'
import { ATTRIBUTE_KIND, ATTRIBUTE_PATH } from './paths.ts'
import type { AttributeAnswer, AttributeRow } from './types.ts'

export const ATTRIBUTE_READ_EFFECTS = [
  'read:product.Attribute',
  'read:product.AttributeValue',
  'read:product.TemplateAttributeLine',
]
const text = (value: unknown) => String(value ?? '')
const order = (a: Row, b: Row) => Number(a.sequence ?? 10) - Number(b.sequence ?? 10)

export async function readAttributes(ctx: Ctx, args: Row): Promise<AttributeAnswer> {
  const requested = new URL(text(args.href) || ATTRIBUTE_PATH, 'http://ket.local')
  if (typeof args.q === 'string') requested.searchParams.set('q', args.q)
  if (args.page != null) requested.searchParams.set('page', String(args.page))
  const query = attributeQuery(requested, Number(args.pageSize) || undefined)
  const url = new URL(query.href, 'http://ket.local')
  const [attributes, values, lines] = await Promise.all([
    ctx.db.select('product.Attribute'),
    ctx.db.select('product.AttributeValue'),
    ctx.db.select('product.TemplateAttributeLine'),
  ])
  const valuesOf = new Map<string, Row[]>()
  for (const value of [...values].sort((a, b) => order(a, b) || text(a.id).localeCompare(text(b.id))))
    valuesOf.set(text(value.attributeId), [...(valuesOf.get(text(value.attributeId)) ?? []), value])
  const products = new Map<string, Set<string>>()
  for (const line of lines)
    products.set(
      text(line.attributeId),
      (products.get(text(line.attributeId)) ?? new Set<string>()).add(text(line.templateId)),
    )
  const filters = ATTRIBUTE_FILTERS.map((group) => ({
    key: group.key,
    selected: attributeFilterValues(group.key, url.searchParams.get(group.key)),
  }))
  const needle = fold(query.q)
  const rows: AttributeRow[] = attributes
    .filter((row) =>
      filters.every(
        (filter) =>
          !filter.selected.length || (filter.selected as readonly string[]).includes(text(row[filter.key])),
      ),
    )
    .filter(
      (row) =>
        !needle ||
        fold(
          `${text(row.name)} ${(valuesOf.get(text(row.id)) ?? []).map((value) => text(value.name)).join(' ')}`,
        ).includes(needle),
    )
    .map((row) => ({
      id: text(row.id),
      name: text(row.name),
      active: row.active !== false,
      usageCount: products.get(text(row.id))?.size ?? 0,
      displayType: text(row.displayType),
      createVariant: text(row.createVariant),
      sequence: Number(row.sequence ?? 10),
      values: (valuesOf.get(text(row.id)) ?? []).map((value) => ({
        id: text(value.id),
        name: text(value.name),
        htmlColor: value.htmlColor == null ? null : text(value.htmlColor),
        sequence: Number(value.sequence ?? 10),
      })),
      editHref: '',
    }))
  const sort = url.searchParams.get('sort'),
    direction = url.searchParams.get('dir') === 'desc' ? -1 : 1
  const byName = (a: AttributeRow, b: AttributeRow) => a.name.localeCompare(b.name, 'vi')
  rows.sort(
    (a, b) =>
      direction *
        (sort === 'name'
          ? byName(a, b)
          : sort === 'usage'
            ? a.usageCount - b.usageCount || byName(a, b)
            : sort === 'values'
              ? a.values.length - b.values.length || byName(a, b)
              : Number(a.sequence) - Number(b.sequence) || byName(a, b)) || a.id.localeCompare(b.id),
  )
  const pages = Math.max(1, Math.ceil(rows.length / query.pageSize)),
    page = Math.min(query.page, pages)
  const href = attributeHref(query.href, { page: page > 1 ? String(page) : null })
  return {
    query: { ...query, page, href },
    total: rows.length,
    page,
    pages,
    counts: { all: rows.length },
    isEmpty: attributes.length === 0,
    rows: rows.slice((page - 1) * query.pageSize, page * query.pageSize).map((row) => ({
      ...row,
      editHref: recordModalHref(href, { kind: ATTRIBUTE_KIND, id: row.id }),
    })),
    ...(page > 1 ? { previous: attributeHref(href, { page: page > 2 ? String(page - 1) : null }) } : {}),
    ...(page < pages ? { next: attributeHref(href, { page: String(page + 1) }) } : {}),
  }
}

export function searchAttributesHandler(ctx: Ctx, args: Row) {
  return readAttributes(ctx, args)
}
