// The product list's one paged read (design system: "Collections are client islands").
//
// The browser sends the list's own URL; this reads it against the list's shape (./shape.ts),
// applies it and answers with one page of rows, the count behind each preset, the reader's saved
// searches, and every link the island follows in place: sort headers, pager, group
// toggles and group pagers. The list-state codec runs only here, so the island never
// guesses how a query is spelled.
//
// Stock is not a dependency of `product_backend`. When it is installed,
// `stock_backend.searchProductTemplates` answers through this same read and adds what
// only stock knows: the sellable quantity, its sort and the out-of-stock preset. Without
// stock there is no stock column, no such sort and no such preset at all.

import {
  and,
  asc,
  bucketEq,
  desc,
  encodeListState,
  eq,
  from,
  inArray,
  isNull,
  parseListState,
} from '@ketvietlab/ketjs'
import type { Ctx, Expr, ListState, Row } from '@ketvietlab/ketjs'
import { compileCategoryListFilter, hasCategoryFilter } from '../../../product/category/tree.ts'
import { compareNames } from '../../../product/search/text-fold.ts'
import { COLLECTION_PAGE_SIZE } from '../../../../ui/collection-state.ts'
import { catalogueTags } from '../tags/catalogue.ts'
import { favoritesOf } from './favorites.ts'
import { matchingTemplates } from './match.ts'
import { PRODUCT_LIST_PAGE_SIZE } from './paths.ts'
import { canSeeMoney } from '../../money.ts'
import { byTemplate, pricing, selling, sellingPrices } from './pricing.ts'
import { cloneState, listUrl, samePath } from './query.ts'
import { decorateRows } from './decorate.ts'
import { productListShape } from './shape.ts'
import type { ProductListAnswer, ProductListGroup, ProductListInput, ProductListStock } from './types.ts'

const MAX_PAGE_SIZE = 100
/** Groups shown at one level; their rows page on their own. */
const GROUP_LIMIT = COLLECTION_PAGE_SIZE

export const readProductList = async (
  ctx: Ctx,
  input: ProductListInput,
  stock?: ProductListStock,
): Promise<ProductListAnswer> => {
  const T = ctx.table('product.Template')
  const url = listUrl(input.href)
  const timezone = typeof input.timezone === 'string' && input.timezone ? input.timezone : 'UTC'
  const asked = Number(input.pageSize)
  const pageSize =
    Number.isInteger(asked) && asked > 0 ? Math.min(asked, MAX_PAGE_SIZE) : PRODUCT_LIST_PAGE_SIZE
  const state = parseListState(productListShape(T, Boolean(stock)), url).state
  const [money, availability] = await Promise.all([
    canSeeMoney(ctx),
    stock ? stock.availability(ctx) : Promise.resolve(null),
  ])
  const categoryTree = hasCategoryFilter(state.filters) ? await ctx.db.select('product.Category') : []
  const outOfStock = availability ? [...availability].filter(([, value]) => value <= 0).map(([id]) => id) : []
  const spec = productListShape(T, Boolean(stock), outOfStock)
  const groupable = new Map((spec.groupable ?? []).map((field) => [field.key, field]))
  const sortable = new Map((spec.sortable ?? []).map((field) => [field.key, field.col]))

  // Search covers the name and description, and the codes and barcodes of the variants.
  const q = state.q?.trim() ?? ''
  const matches = await matchingTemplates(ctx, q)
  const tags = await catalogueTags(ctx)
  const tagMatches = tags.search(q)
  const conditions = (applied: ListState, path: unknown[] = []): Expr[] => {
    const parts: Expr[] = []
    if (!applied.includeArchived) parts.push(eq(T.active!, true))
    const compiled = compileCategoryListFilter(
      spec,
      { ...applied, q: undefined },
      categoryTree,
      timezone,
      (rule) => tags.filter(T.id!, rule),
    )
    if (compiled) parts.push(compiled)
    if (q) parts.push(inArray(T.id!, [...new Set([...matches, ...tagMatches])]))
    path.forEach((value, index) => {
      const selected = applied.groupBy[index]
      const field = selected ? groupable.get(selected.key) : undefined
      if (!field) return
      parts.push(
        value == null
          ? isNull(field.col)
          : selected?.interval
            ? bucketEq(field.col, selected.interval, timezone, String(value))
            : eq(field.col, value),
      )
    })
    return parts
  }
  const where = (applied: ListState, path: unknown[] = []) => {
    const parts = conditions(applied, path)
    return parts.length ? from(T).where(and(...parts)) : from(T)
  }

  const sort = state.sort[0] ?? spec.defaultSort?.[0] ?? { key: 'name', dir: 'asc' as const }
  /** One page of templates under `path`, in the list's order. */
  const pageOf = async (path: unknown[], offset: number, limit: number): Promise<Row[]> => {
    if (sort.key === 'available' && availability) {
      // The figure lives in stock, not in a column: order every match by it, then read the page.
      const matches = await ctx.db.all(where(state, path).select(T.id!, T.name!))
      const figure = (row: Row) => availability.get(String(row.id))
      const ordered = matches.sort((left, right) => {
        const [a, b] = [figure(left), figure(right)]
        // A product that keeps no stock has no figure to order by; it goes last either way.
        if (a === undefined || b === undefined) return a === b ? 0 : a === undefined ? 1 : -1
        return (sort.dir === 'desc' ? b - a : a - b) || compareNames(String(left.name), String(right.name))
      })
      const ids = ordered.slice(offset, offset + limit).map((row) => String(row.id))
      if (!ids.length) return []
      const rows = new Map(
        (await ctx.db.all(from(T).where(inArray(T.id!, ids)))).map((row) => [String(row.id), row]),
      )
      return ids.flatMap((id) => (rows.has(id) ? [rows.get(id)!] : []))
    }
    if (sort.key === 'listPrice') {
      // The column shows the lowest price a selling variant has, which no column holds:
      // order every match by it, as the page prices them, then cut the page.
      const matches = await ctx.db.all(where(state, path))
      const P = ctx.table('product.Product')
      const ids = matches.map((row) => String(row.id))
      const products = ids.length ? await ctx.db.all(from(P).where(inArray(P.templateId!, ids))) : []
      const variantsOf = byTemplate(products)
      const priced = await pricing(ctx, products, selling, false)
      const figure = new Map(
        matches.map((row) => [
          String(row.id),
          Number(sellingPrices(row, variantsOf.get(String(row.id)) ?? [], priced).lowest),
        ]),
      )
      return matches
        .sort((left, right) => {
          const [a, b] = [figure.get(String(left.id))!, figure.get(String(right.id))!]
          return (
            (sort.dir === 'desc' ? b - a : a - b) ||
            compareNames(String(left.name), String(right.name)) ||
            String(left.id).localeCompare(String(right.id))
          )
        })
        .slice(offset, offset + limit)
    }
    if (sort.key === 'name' || !sortable.has(sort.key)) {
      // Databases order text by bytes (production runs the C collation), which puts Á, Đ or
      // Ô after Z. Order the names as Vietnamese reads them, then read the page.
      const matches = await ctx.db.all(where(state, path).select(T.id!, T.name!))
      const ids = matches
        .sort(
          (left, right) =>
            (sort.dir === 'desc' ? -1 : 1) *
              compareNames(String(left.name ?? ''), String(right.name ?? '')) ||
            String(left.id).localeCompare(String(right.id)),
        )
        .slice(offset, offset + limit)
        .map((row) => String(row.id))
      if (!ids.length) return []
      const rows = new Map(
        (await ctx.db.all(from(T).where(inArray(T.id!, ids)))).map((row) => [String(row.id), row]),
      )
      return ids.flatMap((id) => (rows.has(id) ? [rows.get(id)!] : []))
    }
    const col = sortable.get(sort.key)!
    return ctx.db.all(
      where(state, path)
        // The id breaks ties, so two pages never show the same template.
        .orderBy(sort.dir === 'desc' ? desc(col) : asc(col), asc(T.id!))
        .limit(limit)
        .offset(offset),
    )
  }

  const decorate = (templates: Row[]) => decorateRows(ctx, templates, money, availability)
  const href = (applied: ListState): string => encodeListState(applied, url)
  const count = (applied: ListState, path: unknown[] = []) => ctx.db.count(where(applied, path))

  const presetGroup = new Map((spec.presets ?? []).map((preset) => [preset.key, preset.group]))
  const counts = Object.fromEntries(
    await Promise.all(
      (spec.presets ?? []).map(async (preset) => {
        // A group's count ignores its own choice: "Services" counts services whatever type is picked.
        const applied = cloneState(state)
        applied.presets = [
          ...applied.presets.filter((key) => presetGroup.get(key) !== preset.group),
          preset.key,
        ]
        return [preset.key, await count(applied)] as const
      }),
    ),
  )

  const total = await count(state)
  const grouped = state.groupBy.length > 0
  const pages = grouped ? 1 : Math.max(1, Math.ceil(total / pageSize))
  const page = grouped ? 1 : Math.min(Math.max(1, state.page), pages)
  const applied = cloneState(state)
  applied.page = page

  const groupsAt = async (path: unknown[]): Promise<ProductListGroup[]> => {
    const selected = state.groupBy[path.length]!
    const field = groupable.get(selected.key)
    if (!field) return []
    const found = await ctx.db.group(
      where(state, path)
        .groupBy({ col: field.col, interval: selected.interval, timezone })
        .orderGroupsBy({ by: 'key', dir: 'asc' })
        .limit(GROUP_LIMIT),
    )
    const refs =
      selected.key === 'categoryId' ? 'product.Category' : selected.key === 'uomId' ? 'uom.Unit' : null
    const values = found.flatMap((group) => (group.key[0] == null ? [] : [String(group.key[0])]))
    const refNames =
      refs && values.length
        ? new Map(
            (await ctx.db.all(from(ctx.table(refs)).where(inArray(ctx.table(refs).id!, values)))).map(
              (row) => [String(row.id), String(row.name)],
            ),
          )
        : new Map<string, string>()
    return Promise.all(
      found.map(async (group) => {
        const value = group.key[0] ?? null
        const nextPath = [...path, value]
        const id = JSON.stringify(nextPath)
        const open = state.openGroups.some((candidate) => samePath(candidate, nextPath))
        const toggled = cloneState(applied)
        toggled.openGroups = open
          ? toggled.openGroups.filter((candidate) => !samePath(candidate.slice(0, nextPath.length), nextPath))
          : [...toggled.openGroups, nextPath]
        const leaf = nextPath.length === state.groupBy.length
        const size = Number(group.count)
        const groupPage = Math.min(
          Math.max(1, state.groupPages[id] ?? 1),
          Math.max(1, Math.ceil(size / pageSize)),
        )
        const pagedTo = (target: number): string => {
          const paged = cloneState(applied)
          if (target <= 1) delete paged.groupPages[id]
          else paged.groupPages[id] = target
          return href(paged)
        }
        const start = (groupPage - 1) * pageSize
        return {
          id,
          field: selected.key,
          value,
          name: value == null ? null : (refNames.get(String(value)) ?? null),
          count: size,
          open,
          href: href(toggled),
          ...(open && !leaf ? { groups: await groupsAt(nextPath) } : {}),
          ...(open && leaf ? { rows: await decorate(await pageOf(nextPath, start, pageSize)) } : {}),
          ...(open && leaf && size > pageSize
            ? {
                pager: {
                  from: start + 1,
                  to: Math.min(start + pageSize, size),
                  total: size,
                  previous: groupPage > 1 ? pagedTo(groupPage - 1) : null,
                  next: start + pageSize < size ? pagedTo(groupPage + 1) : null,
                },
              }
            : {}),
        }
      }),
    )
  }

  const [rows, groups, favorites, recorded] = await Promise.all([
    grouped ? Promise.resolve([]) : pageOf([], (page - 1) * pageSize, pageSize).then(decorate),
    grouped ? groupsAt([]) : Promise.resolve(null),
    favoritesOf(ctx, spec, state),
    total > 0 ? Promise.resolve(true) : ctx.db.count(from(T)).then((all) => all > 0),
  ])
  const sortLinks = Object.fromEntries(
    [...sortable.keys()].map((key) => {
      const next = cloneState(applied)
      next.sort = [{ key, dir: sort.key === key && sort.dir === 'asc' ? 'desc' : 'asc' }]
      next.page = 1
      next.groupPages = {}
      return [key, href(next)]
    }),
  )
  const pagedTo = (target: number): string => {
    const next = cloneState(applied)
    next.page = target
    return href(next)
  }
  const tagChoice = (id: string, name: string) => {
    const next = cloneState(applied)
    const current = next.filters.find(
      (node) => node.kind === 'rule' && node.field === 'tagId' && node.operator === 'equals',
    )
    next.filters = next.filters.filter(
      (node) => !(node.kind === 'rule' && node.field === 'tagId' && node.operator === 'equals'),
    )
    if (id) next.filters.push({ kind: 'rule', field: 'tagId', operator: 'equals', value: id })
    next.page = 1
    next.openGroups = []
    next.groupPages = {}
    next.favoriteId = undefined
    return { id, name, href: href(next), active: current?.kind === 'rule' ? current.value === id : !id }
  }
  return {
    tags: [tagChoice('', ''), ...tags.choices.map((tag) => tagChoice(tag.id, tag.name))],
    query: applied,
    href: href(applied),
    total,
    page,
    pages,
    pageSize,
    rows,
    groups,
    counts,
    isEmpty: !recorded,
    sort: sortLinks,
    previous: !grouped && page > 1 ? pagedTo(page - 1) : null,
    next: !grouped && page < pages ? pagedTo(page + 1) : null,
    favorites,
    money,
    stock: Boolean(stock),
  }
}
