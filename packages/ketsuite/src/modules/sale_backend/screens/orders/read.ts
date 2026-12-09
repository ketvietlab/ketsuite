import { encodeListState, parseListState } from '@ketvietlab/ketjs'
import type { ListState, Route, ServeContext } from '@ketvietlab/ketjs'
import type { FaifoTableGroup } from 'faifo-design'
import { LIST_PAGE_SIZE, loadListGroups } from '../../../backend/list-search.ts'
import { optionalRead } from '../../../backend/optional-read.ts'
import { rowListBar, rowListTarget } from '../../../backend/row-list-read.ts'
import type { RowListAnswer } from '../../../backend/row-list-read.ts'
import { localeQuery } from '../../../backend/screen.ts'
import type { AnyRow } from '../../../backend/screen.ts'
import { formatNumber } from '../../../../ui/index.ts'
import type { TableGroup } from '../../../../ui/index.ts'
import { saleGroupLabel } from '../search/labels.ts'
import { saleOrderListSearch } from '../search/order-spec.ts'
import { orderBarOptions } from './bar.ts'
import { loadSalePartnerNames } from './collection.ts'
import { orderRow } from './columns.ts'
import { ORDERS_PATH } from './paths.ts'
import { orderPrintReport } from './print.ts'

/** A list with no query: what `encodeListState` writes for it is only the URL's other parameters. */
const EMPTY_STATE: ListState = {
  presets: [],
  filters: [],
  groupBy: [],
  sort: [],
  openGroups: [],
  groupPages: {},
  page: 1,
  includeArchived: false,
}

const flatten = (items: ReadonlyArray<TableGroup<AnyRow>>): TableGroup<AnyRow>[] =>
  items.flatMap((item) => [item, ...flatten(item.children ?? [])])

/**
 * One page of confirmed sales orders for the list URL the island asks about. The database
 * filters, sorts, groups and counts (`sale.listOrders`); this only shapes its answer.
 */
export const readOrders = async (
  ctx: ServeContext,
  url: URL,
  req: Parameters<Route>[1],
  href: unknown,
): Promise<RowListAnswer | null | undefined> => {
  if (!(await ctx.allows('sale.listOrders', url, req))) return null
  const target = rowListTarget(url, href, ORDERS_PATH)
  if (!target) return undefined
  const _ = ctx.translate(ctx.localeOf(url, req))
  const spec = saleOrderListSearch
  const parsed = parseListState(spec, target).state
  const grouped = parsed.groupBy.length > 0
  // The analysis on a product page opens the orders that sold one variant (P32).
  const productId = target.searchParams.get('productId') || null
  const narrowed = productId ? { productId } : {}
  const list = (state: ListState) =>
    ctx.call(
      'sale.listOrders',
      { state: 'sale', listState: state, listMode: grouped ? 'count' : 'rows', ...narrowed },
      url,
      req,
    ) as Promise<{ rows: AnyRow[]; total: number }>
  let result = await list(parsed)
  // `sale.listOrders` slices a page of `LIST_PAGE_SIZE` rows; the pager counts the same ones.
  const pageSize = LIST_PAGE_SIZE
  const pages = Math.max(1, Math.ceil(result.total / pageSize))
  const page = grouped ? 1 : Math.min(Math.max(1, parsed.page || 1), pages)
  const applied: ListState = { ...parsed, page }
  if (page !== parsed.page && !grouped) result = await list(applied)

  const groups = grouped
    ? await loadListGroups(ctx, target, req, applied, 'Asia/Ho_Chi_Minh', {
        groupFunction: 'sale.listOrders',
        listFunction: 'sale.listOrders',
        listArgs: { state: 'sale', ...narrowed },
        groupArgs: { listMode: 'groups' },
        label: (key, value) => saleGroupLabel(_, key, value),
      })
    : null
  // Group keys stay stable partner IDs; labels remain customer names.
  if (groups) {
    const customerGroups = flatten(groups).filter(
      (item) => applied.groupBy[item.depth ?? 0]?.key === 'partnerName',
    )
    const names = await loadSalePartnerNames(
      customerGroups.map((item) => String(JSON.parse(item.id).at(-1))),
      (ids) => ctx.call('partner.listPartners', { ids }, url, req) as Promise<AnyRow[]>,
    )
    for (const item of customerGroups)
      item.label = String(names.get(String(JSON.parse(item.id).at(-1))) ?? '—')
  }

  const printReport = await orderPrintReport(ctx, url, req)
  const view = (row: AnyRow) => orderRow(_, row, localeQuery(target), printReport)
  const asGroups = (nodes: readonly TableGroup<AnyRow>[]): FaifoTableGroup[] =>
    nodes.map((node) => ({
      id: node.id,
      label: node.label,
      count: node.count,
      open: node.open,
      href: node.href,
      ...(node.pager ? { pager: node.pager } : {}),
      ...(node.rows ? { rows: node.rows.map(view) } : {}),
      ...(node.children ? { children: asGroups(node.children) } : {}),
    }))

  // The URL holds the query with its defaults left out: the spec's own order is no `sort`.
  const defaultOrder = JSON.stringify(spec.defaultSort ?? [])
  const hrefOf = (state: ListState) =>
    encodeListState(JSON.stringify(state.sort) === defaultOrder ? { ...state, sort: [] } : state, target)
  const order = applied.sort[0] ?? spec.defaultSort?.[0] ?? null
  const sort = Object.fromEntries(
    (spec.sortable ?? []).map((field) => [
      field.key,
      hrefOf({
        ...applied,
        sort: [{ key: field.key, dir: order?.key === field.key && order.dir === 'asc' ? 'desc' : 'asc' }],
        page: 1,
        groupPages: {},
      }),
    ]),
  )
  const query = Boolean(
    applied.q || applied.presets.length || applied.filters.length || applied.groupBy.length,
  )
  return {
    query: { q: applied.q ?? '', page },
    href: hrefOf(applied),
    total: result.total,
    page,
    pages,
    pageSize,
    summary: `${_('sale_backend.orderList.summary.total')}: ${formatNumber(_.locale, result.total)}`,
    rows: grouped ? [] : result.rows.map(view),
    groups: groups ? asGroups(groups) : null,
    counts: {},
    isEmpty: result.total === 0 && !query && !productId,
    sort,
    sorted: order ? { key: order.key, dir: order.dir } : null,
    previous: !grouped && page > 1 ? hrefOf({ ...applied, page: page - 1 }) : null,
    next: !grouped && page < pages ? hrefOf({ ...applied, page: page + 1 }) : null,
    clear: encodeListState(EMPTY_STATE, target),
    search: await rowListBar(
      ctx,
      url,
      req,
      spec,
      new URL(hrefOf(applied), target),
      await orderBarOptions(ctx, url, req, _),
      applied,
    ),
  }
}

/** The variant an order list is narrowed to, for the notice above it; nothing when it is not narrowed. */
export const narrowedVariant = async (
  ctx: ServeContext,
  url: URL,
  req: Parameters<Route>[1],
  productId: string,
): Promise<string> => {
  const variant = (
    await optionalRead<AnyRow[]>(
      ctx,
      'product.listVariants',
      { ids: [productId], includeArchived: true },
      url,
      req,
      [],
    )
  )[0]
  return String(variant?.displayName ?? variant?.defaultCode ?? productId)
}
