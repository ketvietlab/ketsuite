import { json, text } from '@ketvietlab/ketjs'
import type { Row, Route, ServeContext, Translator } from '@ketvietlab/ketjs'
import { readForm } from '../../backend/forms.ts'
import { searchFilterLabels } from '../../backend/search-filter.ts'
import { LIST_PATH, queryFromUrl, type Props, type Answer } from './shared.ts'
import { formatMoney } from '../../../ui/money-format.ts'

/** One filter at a time: a state, the spends still waiting for their invoice, the purchase list, or mine. */
export const FILTERS = [
  'mine',
  'submitted',
  'approved',
  'awaiting',
  'list02',
  'draft',
  'posted',
  'refused',
  'cancel',
]
const filterLabel = (_: Translator, id: string) =>
  _(['mine', 'awaiting', 'list02'].includes(id) ? `expense.filter_${id}` : `expense.state_${id}`)

export function searchConfig(url: URL, _: Translator): Props['search'] {
  const chosen = url.searchParams.get('filter')
  const filters = FILTERS.map((id) => ({ id, label: filterLabel(_, id), active: id === chosen }))
  return {
    name: 'expense-filter',
    query: url.searchParams.get('q') ?? '',
    presentation: 'expanded',
    applyOnInput: true,
    capabilities: { groupBy: false, favorites: false, customFilters: false },
    facets: filters.filter((item) => item.active).map((item) => ({ ...item, type: 'filter' as const })),
    filters,
    groupBy: [],
    favorites: [],
    customFilterFields: [],
    labels: searchFilterLabels(_, { searchPlaceholder: _('expense.search') }),
  }
}

export const COLUMNS = ['name', 'date', 'branch', 'category', 'ref', 'source', 'document', 'total', 'state']
const LIST02_COLUMNS = ['name', 'date', 'sellerName', 'sellerIdNumber', 'sellerAddress', 'ref', 'total']

export function listLabels(_: Translator): Props['labels'] {
  return {
    empty: _('expense.empty'),
    emptyHint: _('expense.emptyHint'),
    region: _('backend.table.results'),
    selectAll: _('backend.table.selectAll'),
    selectRow: _('backend.table.selectRow'),
    sortedAscending: _('backend.table.sortAscending'),
    sortedDescending: _('backend.table.sortDescending'),
    previousPage: _('backend.chrome.previous'),
    nextPage: _('backend.chrome.next'),
    loading: _('backend.relation.loading'),
    loadError: _('expense.loadFailed'),
    retry: _('backend.relation.retry'),
    denied: _('expense.denied'),
    title: _('expense.title'),
    noMatches: _('expense.noMatches'),
    noMatchesHint: _('expense.noMatchesHint'),
    offline: _('expense.offline'),
    name: _('expense.name'),
    date: _('expense.date'),
    branch: _('expense.branchId'),
    category: _('expense.categoryId'),
    ref: _('expense.ref'),
    source: _('expense.source'),
    document: _('expense.document'),
    total: _('expense.total'),
    state: _('expense.state'),
    sellerName: _('expense.sellerName'),
    sellerIdNumber: _('expense.sellerIdNumber'),
    sellerAddress: _('expense.sellerAddress'),
  }
}

const formatDate = (value: unknown) => {
  const [year, month, day] = String(value ?? '').split('-')
  return year && month && day ? `${day}/${month}/${year}` : ''
}
// Expenses are kept in đồng; a claimed amount keeps the decimals it was entered with.
const moneyText = (value: unknown, lang: 'vi' | 'en') =>
  formatMoney({ locale: lang }, Number(value ?? 0), 'VND', { maximumFractionDigits: 2 })

export const expenseRead =
  (ctx: ServeContext): Route =>
  async (url, req) => {
    if (req.method !== 'POST') return text('POST', { status: 405 })
    if (req.headers.origin) {
      try {
        if (new URL(String(req.headers.origin)).host !== String(req.headers.host))
          return text('Forbidden', { status: 403 })
      } catch {
        return text('Forbidden', { status: 403 })
      }
    }
    const input = await readForm(req)
    let target: URL
    try {
      target = new URL(input.href ?? '', url)
    } catch {
      return text('Invalid URL', { status: 400 })
    }
    if (
      !input.href ||
      target.origin !== url.origin ||
      target.pathname !== LIST_PATH ||
      ['company', 'branch', 'lang'].some((key) => target.searchParams.get(key) !== url.searchParams.get(key))
    )
      return text('Invalid collection scope', { status: 400 })
    if (!(await ctx.allows('expense.listExpenses', target, req))) return text('Forbidden', { status: 403 })
    let query = queryFromUrl(target)
    const filter = FILTERS.includes(target.searchParams.get('filter') ?? '')
      ? target.searchParams.get('filter')!
      : ''
    const read = (page: number) =>
      ctx.call(
        'expense.listExpenses',
        { search: query.q, filter, offset: (page - 1) * query.pageSize, limit: query.pageSize },
        target,
        req,
      ) as Promise<{ rows: Row[]; total: number }>
    let result = await read(query.page)
    const pages = Math.max(1, Math.ceil(result.total / query.pageSize)),
      page = Math.min(pages, query.page)
    if (page !== query.page) result = await read(page)
    const hrefAt = (n: number) => {
      const next = new URL(query.href, url)
      if (n === 1) next.searchParams.delete('page')
      else next.searchParams.set('page', String(n))
      return next.pathname + next.search
    }
    query = { ...query, page, href: hrefAt(page) }
    target = new URL(query.href, url)
    const lang = target.searchParams.get('lang') === 'en' ? 'en' : 'vi'
    const _ = ctx.translate(lang)
    const rows = result.rows.map((row) => {
      const detail = new URL(LIST_PATH + '/' + encodeURIComponent(String(row.id)), target)
      for (const key of ['lang', 'company', 'branch'])
        if (target.searchParams.has(key)) detail.searchParams.set(key, target.searchParams.get(key)!)
      detail.searchParams.set('returnTo', query.href)
      return {
        ...row,
        id: String(row.id),
        date: formatDate(row.date),
        source: _(`expense.source_${String(row.source)}`),
        // A spend without an invoice reads as where it goes: the purchase list or a cost not deducted.
        document:
          row.document === 'none' && row.noInvoice
            ? _(`expense.noInvoice_${String(row.noInvoice)}`)
            : _(`expense.document_${String(row.document)}`),
        total: moneyText(row.total, lang),
        stateLabel: _(`expense.state_${String(row.state)}`),
        detailHref: detail.pathname + detail.search,
      }
    })
    const answer: Answer & { columns: string[] } = {
      query,
      rows,
      total: result.total,
      page,
      pages,
      counts: {},
      search: searchConfig(target, _),
      isEmpty: !result.total && !query.q && !filter,
      sort: {},
      previous: page > 1 ? hrefAt(page - 1) : undefined,
      next: page < pages ? hrefAt(page + 1) : undefined,
      columns: filter === 'list02' ? LIST02_COLUMNS : COLUMNS,
    }
    return json({ ok: true, value: answer })
  }
