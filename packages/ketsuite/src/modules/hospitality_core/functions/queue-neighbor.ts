import type { Route, ServeContext } from '@ketvietlab/ketjs'
import { rowAnchorHref } from 'faifo-design'
import { recordModalHref } from '../../../ui/record-islands.tsx'
import { hospitalityCollections, normalizeHospitalityCollectionQuery } from './collection-search.ts'

export type HospitalityQueueNeighbor = { nextId: string | null; nextHref: string | null; listHref: string }
const owners = {
  notice: {
    name: 'searchStayNotices',
    path: '/admin/hospitality/stay-notices',
    recordKind: 'hospitality.notice',
  },
  cleaningTask: {
    name: 'searchCleaningTasks',
    path: '/admin/hospitality/housekeeping',
    recordKind: 'hospitality.cleaningTask',
  },
} as const
type Query = ReturnType<typeof normalizeHospitalityCollectionQuery>
type Page = { rows: Array<{ id: string }>; total: number; page: number; pages: number; query: Query }

/** Read at most the current page and its successor, through the actor's actual collection reader. */
export async function readHospitalityQueueNeighbor(
  ctx: ServeContext,
  current: URL,
  req: Parameters<Route>[1],
  kind: keyof typeof owners,
  id: string,
  presentation: 'modal' | 'workspace' = 'modal',
): Promise<HospitalityQueueNeighbor | null> {
  const owner = owners[kind],
    fn = `hospitality_core.${owner.name}`
  if (!(await ctx.allows(fn, current, req))) return null
  const definition = hospitalityCollections.find((item) => item.name === owner.name)!
  let source = current
  const requested = current.searchParams.get('returnTo')
  if (requested) {
    try {
      const candidate = new URL(requested, current)
      if (candidate.origin === current.origin && candidate.pathname === owner.path) source = candidate
    } catch {
      /* Ignore a malformed return destination. */
    }
  }
  const input = normalizeHospitalityCollectionQuery(
    {
      ...Object.fromEntries(source.searchParams),
      page: Number(source.searchParams.get('page')),
      pageSize: Number(source.searchParams.get('pageSize')),
      propertyId: source.searchParams.get('property'),
      roomTypeId: source.searchParams.get('roomType'),
      floorId: source.searchParams.get('floor'),
    },
    definition,
  )
  const first = (await ctx.call(fn, input, current, req)) as Page
  const index = first.rows.findIndex((row) => String(row.id) === id)
  if (index < 0 || first.total < 2) return null
  const href = (query: Query) => {
    const target = new URL(owner.path, current)
    for (const key of ['company', 'companies', 'branch', 'branches', 'lang'])
      for (const value of current.searchParams.getAll(key)) target.searchParams.append(key, value)
    for (const key of [
      'q',
      'state',
      'sort',
      'direction',
      'page',
      'pageSize',
      'from',
      'to',
      'assignee',
    ] as const) {
      const value = query[key]
      if (value != null && value !== '' && (key !== 'state' || value !== 'all'))
        target.searchParams.set(key, String(value))
    }
    for (const [key, value] of [
      ['property', query.propertyId],
      ['roomType', query.roomTypeId],
      ['floor', query.floorId],
    ] as const)
      if (value) target.searchParams.set(key, value)
    return target
  }
  const list = href(first.query)
  let next: { id: string } | undefined = first.rows[index + 1]
  let nextQuery = first.query
  if (!next && first.page < first.pages) {
    const page = (await ctx.call(fn, { ...input, page: first.page + 1 }, current, req)) as Page
    next = page.rows.find((row) => String(row.id) !== id)
    nextQuery = page.query
  }
  let nextHref: string | null = null
  if (next) {
    const target = href(nextQuery)
    if (presentation === 'workspace' && kind === 'cleaningTask') {
      const workspace = new URL(
        `/admin/hospitality/housekeeping/tasks/${encodeURIComponent(String(next.id))}`,
        current,
      )
      for (const key of ['company', 'companies', 'branch', 'branches', 'lang'])
        for (const value of current.searchParams.getAll(key)) workspace.searchParams.append(key, value)
      workspace.searchParams.set('returnTo', rowAnchorHref(target.pathname + target.search, String(next.id)))
      nextHref = workspace.pathname + workspace.search
    } else nextHref = recordModalHref(target.href, { kind: owner.recordKind, id: String(next.id) })
  }
  return {
    nextId: next ? String(next.id) : null,
    nextHref,
    listHref: rowAnchorHref(list.pathname + list.search, id),
  }
}
