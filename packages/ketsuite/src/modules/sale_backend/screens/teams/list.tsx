import type { IslandController } from '@ketvietlab/ketjs-view'
import { Badge, Button, FaifoTable, ListChrome, Notice, Stack, Text } from 'faifo-design'
import { IslandRegion, PoliteStatus } from '../../../../ui/client/island-markup.tsx'
import { createPagedCollectionStore } from '../../../../ui/client/paged-collection-store.ts'
import { TEAM_PATH } from './paths.ts'
import { teamHref, teamQuery } from './query.ts'
import type { TeamAnswer, TeamProps, TeamQuery, TeamRow } from './types.ts'

function createBundle(props: TeamProps) {
  const browser =
    typeof window === 'undefined'
      ? undefined
      : {
          href: () => location.href,
          online: () => navigator.onLine,
          fetch: window.fetch.bind(window),
          push: (href: string) => history.pushState(history.state, '', href),
          replace: (href: string) => history.replaceState(history.state, '', href),
        }
  const href = (q: TeamQuery) =>
    teamHref(q.href, { q: q.q || null, page: q.page > 1 ? String(q.page) : null })
  const range = (answer: TeamAnswer) =>
    `${answer.total ? (answer.page - 1) * answer.query.pageSize + 1 : 0}–${Math.min(answer.total, answer.page * answer.query.pageSize)} / ${answer.total}`
  const store = createPagedCollectionStore<TeamQuery, TeamAnswer>({
    source: props.source,
    query: props.query,
    href,
    announce: range,
    browser,
  })
  const labels = props.labels
  const failed = () => ['failed', 'offline', 'denied'].includes(store.phase())
  const click = (event: MouseEvent) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return
    const target = event.target instanceof Element ? event.target : null
    if (target?.closest('#sale-team-retry')) {
      event.preventDefault()
      store.retry()
      return
    }
    const link = target?.closest<HTMLAnchorElement>('a[href]')
    if (!link || link.target || link.hasAttribute('download')) return
    const next = new URL(link.href),
      current = new URL(location.href)
    if (
      next.origin !== current.origin ||
      next.pathname !== TEAM_PATH ||
      ['record', 'create', 'dialog'].some((key) => next.searchParams.has(key)) ||
      ['lang', 'company', 'branch'].some(
        (key) => next.searchParams.get(key) !== current.searchParams.get(key),
      )
    )
      return
    event.preventDefault()
    store.navigate(teamQuery(next))
  }
  const hold = (ctx: Parameters<NonNullable<IslandController['mount']>>[0]) => {
    const held = bundles.get(props.key)
    if (held) {
      held.refs++
      ctx.lifetime.addEventListener(
        'abort',
        () => {
          if (--held.refs === 0) {
            held.bundle.dispose()
            bundles.delete(props.key)
          }
        },
        { once: true },
      )
    }
    ;(ctx.root as unknown as HTMLElement).addEventListener('click', click, { signal: ctx.lifetime })
  }
  const controls: IslandController = {
    view: () => {
      const query = store.query(),
        url = new URL(href(query), 'http://ket.local'),
        answer = store.value()
      return (
        <IslandRegion marker="sale-team-controls">
          {ListChrome({
            search: {
              id: 'sale-team-search',
              action: TEAM_PATH,
              name: 'q',
              value: query.q,
              label: labels.search!,
              placeholder: labels.search!,
              submitLabel: labels.searchSubmit!,
              hidden: Object.fromEntries(
                ['lang', 'company', 'branch', 'status', 'sort', 'dir'].flatMap((key) =>
                  url.searchParams.has(key) ? [[key, url.searchParams.get(key)!]] : [],
                ),
              ),
            },
            filtersLabel: labels.status,
            facets: ['active', 'archived', 'all'].map((key) => ({
              id: key,
              label: labels[key]!,
              href: teamHref(href(query), { status: key === 'active' ? null : key, page: null }),
              active: (url.searchParams.get('status') ?? 'active') === key,
              count: answer && !failed() ? answer.counts[key as keyof typeof answer.counts] : undefined,
            })),
          })}
        </IslandRegion>
      )
    },
    mount: (ctx) => {
      hold(ctx)
      const root = ctx.root as unknown as HTMLElement
      root.addEventListener(
        'input',
        (event) => {
          const input = event.target
          if (input instanceof HTMLInputElement && input.id === 'sale-team-search') store.search(input.value)
        },
        { signal: ctx.lifetime },
      )
      root.addEventListener(
        'submit',
        (event) => {
          const form = event.target
          if (!(form instanceof HTMLFormElement) || !form.querySelector('#sale-team-search')) return
          event.preventDefault()
          const next = teamHref(href(store.query()), {
            q: String(new FormData(form).get('q') ?? ''),
            page: null,
          })
          store.navigate(teamQuery(new URL(next, location.href)))
        },
        { signal: ctx.lifetime },
      )
    },
  }
  const results: IslandController = {
    view: () => {
      const answer = store.value(),
        query = store.query(),
        url = new URL(href(query), 'http://ket.local')
      return (
        <IslandRegion marker="sale-team-results" busy={store.phase() === 'loading'}>
          <Stack
            items={[
              failed() ? (
                <Notice
                  tone="danger"
                  title={
                    labels[
                      store.phase() === 'denied'
                        ? 'denied'
                        : store.phase() === 'offline'
                          ? 'offline'
                          : 'loadError'
                    ]
                  }
                  message=""
                  actions={<Button id="sale-team-retry" label={labels.retry!} variant="secondary" />}
                />
              ) : null,
              failed() && !answer ? null : (
                <FaifoTable<TeamRow>
                  columns={['name', 'leaderName', 'memberCount', 'monthlyTarget'].map((key) => ({
                    key,
                    label: labels[key]!,
                    priority: key === 'name' ? ('primary' as const) : undefined,
                    ...(key === 'memberCount'
                      ? { kind: 'number' as const }
                      : key === 'monthlyTarget'
                        ? { kind: 'currency' as const }
                        : {}),
                    cell: (row: TeamRow) =>
                      key === 'name' ? (
                        row.active ? (
                          row.name
                        ) : (
                          <Stack items={[row.name, <Badge label={labels.archived!} />]} />
                        )
                      ) : (
                        String(row[key] ?? '') || '—'
                      ),
                    ...(key === 'name' || key === 'monthlyTarget'
                      ? {
                          sortHref: teamHref(href(query), {
                            sort: key === 'name' ? null : 'target',
                            dir:
                              url.searchParams.get('sort') === (key === 'name' ? null : 'target') &&
                              url.searchParams.get('dir') !== 'desc'
                                ? 'desc'
                                : null,
                            page: null,
                          }),
                          sortDirection:
                            (url.searchParams.get('sort') ?? 'name') === (key === 'name' ? 'name' : 'target')
                              ? url.searchParams.get('dir') === 'desc'
                                ? ('desc' as const)
                                : ('asc' as const)
                              : undefined,
                        }
                      : {}),
                  }))}
                  rows={answer?.rows ?? []}
                  id={(row) => row.id}
                  rowHref={(row) => row.editHref}
                  responsive="stack"
                  busy={store.dimmed()}
                  loading={!answer && !failed() ? { rows: 8 } : undefined}
                  labels={{
                    ...labels,
                    ...(answer && !answer.isEmpty
                      ? { empty: labels.noMatches!, emptyHint: labels.noMatchesHint! }
                      : {}),
                  }}
                />
              ),
              <PoliteStatus>
                <Text visuallyHidden>{store.announcement()}</Text>
              </PoliteStatus>,
            ]}
          />
        </IslandRegion>
      )
    },
    mount: (ctx) => {
      hold(ctx)
      window.addEventListener('popstate', () => store.navigate(teamQuery(new URL(location.href)), 'none'), {
        signal: ctx.lifetime,
      })
      window.addEventListener('online', () => store.retry(), { signal: ctx.lifetime })
      window.addEventListener('offline', () => store.retry(), { signal: ctx.lifetime })
      document.addEventListener(
        'faifo:records-changed',
        (event) => {
          const detail = (event as CustomEvent).detail
          if (!detail?.kind || String(detail.kind).startsWith('sale.')) {
            event.preventDefault()
            store.invalidate()
          }
        },
        { signal: ctx.lifetime },
      )
      void store.load()
    },
  }
  const footer: IslandController = {
    view: () => {
      const answer = store.value()
      return (
        <IslandRegion marker="sale-team-footer">
          {answer && !failed()
            ? ListChrome({
                pager: {
                  label: labels.title!,
                  summary: range(answer),
                  previousHref: answer.previous,
                  nextHref: answer.next,
                  previousLabel: labels.previousPage!,
                  nextLabel: labels.nextPage!,
                },
              })
            : null}
        </IslandRegion>
      )
    },
    mount: hold,
  }
  return { controls, results, footer, dispose: () => store.dispose() }
}
const bundles = new Map<string, { bundle: ReturnType<typeof createBundle>; refs: number }>()
const bundle = (props: TeamProps) => {
  if (typeof window === 'undefined') return createBundle(props)
  if (!bundles.has(props.key)) bundles.set(props.key, { bundle: createBundle(props), refs: 0 })
  return bundles.get(props.key)!.bundle
}
export const teamControls = (props: TeamProps) => bundle(props).controls
export const teamResults = (props: TeamProps) => bundle(props).results
export const teamFooter = (props: TeamProps) => bundle(props).footer
