import type { IslandController } from '@ketvietlab/ketjs-view'
import { Badge, Button, FaifoTable, Inline, ListChrome, Menu, Notice, Stack, Text } from 'faifo-design'
import { IslandRegion, PoliteStatus } from '../../../../ui/client/island-markup.tsx'
import { createPagedCollectionStore } from '../../../../ui/client/paged-collection-store.ts'
import { formatNumber } from '../../../../ui/number-format.ts'
import { ATTRIBUTE_PATH } from './paths.ts'
import { ATTRIBUTE_FILTERS, attributeFilterValues, attributeHref, attributeQuery } from './query.ts'
import type { AttributeAnswer, AttributeProps, AttributeQuery, AttributeRow } from './types.ts'

type ColumnKey = 'name' | 'values' | 'valueCount' | 'usageCount' | 'displayType' | 'createVariant'
const COLUMNS: { key: ColumnKey; sort?: string }[] = [
  { key: 'name', sort: 'name' },
  { key: 'values' },
  { key: 'valueCount', sort: 'values' },
  { key: 'usageCount', sort: 'usage' },
  { key: 'displayType' },
  { key: 'createVariant' },
]

function createBundle(props: AttributeProps) {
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
  const href = (q: AttributeQuery) =>
    attributeHref(q.href, { q: q.q || null, page: q.page > 1 ? String(q.page) : null })
  const range = (answer: AttributeAnswer) =>
    `${answer.total ? (answer.page - 1) * answer.query.pageSize + 1 : 0}–${Math.min(answer.total, answer.page * answer.query.pageSize)} / ${answer.total}`
  const store = createPagedCollectionStore<AttributeQuery, AttributeAnswer>({
    source: props.source,
    query: props.query,
    href,
    announce: range,
    browser,
  })
  const labels = props.labels
  const lang = props.lang
  const cell = (key: ColumnKey, row: AttributeRow) => {
    if (key === 'name')
      return row.active ? row.name : <Inline items={[row.name, <Badge label={labels.archived!} />]} />
    if (key === 'values')
      return (
        <Inline
          items={[
            ...row.values.slice(0, 3).map((value) => <Badge label={value.name} />),
            ...(row.values.length > 3 ? [<Badge label={`+${row.values.length - 3}`} />] : []),
            ...(!row.values.length ? [<Badge label={labels.noValues!} />] : []),
          ]}
        />
      )
    if (key === 'valueCount') return formatNumber(lang, row.values.length)
    if (key === 'usageCount') return formatNumber(lang, row.usageCount)
    return labels[`${key}.${row[key]}`] ?? row[key]
  }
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
    if (target?.closest('#attribute-retry')) {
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
      next.pathname !== ATTRIBUTE_PATH ||
      ['record', 'create', 'dialog'].some((key) => next.searchParams.has(key)) ||
      ['lang', 'company', 'branch'].some(
        (key) => next.searchParams.get(key) !== current.searchParams.get(key),
      )
    )
      return
    event.preventDefault()
    store.navigate(attributeQuery(next))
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
        url = new URL(href(query), 'http://ket.local')
      return (
        <IslandRegion marker="attribute-controls">
          {ListChrome({
            search: {
              id: 'attribute-search',
              action: ATTRIBUTE_PATH,
              name: 'q',
              value: query.q,
              label: labels.search!,
              placeholder: labels.search!,
              submitLabel: labels.searchSubmit!,
              hidden: Object.fromEntries(
                [
                  'lang',
                  'company',
                  'branch',
                  'sort',
                  'dir',
                  ...ATTRIBUTE_FILTERS.map((group) => group.key),
                ].flatMap((key) => (url.searchParams.has(key) ? [[key, url.searchParams.get(key)!]] : [])),
              ),
            },
            filterMenus: (
              <>
                {ATTRIBUTE_FILTERS.map((group) => {
                  const chosen = attributeFilterValues(group.key, url.searchParams.get(group.key))
                  return Menu({
                    id: `attribute-filter-${group.key}`,
                    label: `${labels[group.key]}${chosen.length ? `: ${chosen.map((value) => labels[`${group.key}.${value}`]).join(', ')}` : ''}`,
                    size: 'compact',
                    selectionMode: 'multiple',
                    items: group.values.map((value) => {
                      const next = chosen.includes(value)
                        ? chosen.filter((item) => item !== value)
                        : group.values.filter((item) => item === value || chosen.includes(item))
                      return {
                        id: value,
                        label: labels[`${group.key}.${value}`]!,
                        checked: chosen.includes(value),
                        href: attributeHref(href(query), {
                          [group.key]: next.length ? next.join(',') : null,
                          page: null,
                        }),
                      }
                    }),
                  })
                })}
              </>
            ),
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
          if (input instanceof HTMLInputElement && input.id === 'attribute-search') store.search(input.value)
        },
        { signal: ctx.lifetime },
      )
      root.addEventListener(
        'submit',
        (event) => {
          const form = event.target
          if (!(form instanceof HTMLFormElement) || !form.querySelector('#attribute-search')) return
          event.preventDefault()
          const next = attributeHref(href(store.query()), {
            q: String(new FormData(form).get('q') ?? ''),
            page: null,
          })
          store.navigate(attributeQuery(new URL(next, location.href)))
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
        <IslandRegion marker="attribute-results" busy={store.phase() === 'loading'}>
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
                  actions={<Button id="attribute-retry" label={labels.retry!} variant="secondary" />}
                />
              ) : null,
              failed() && !answer ? null : (
                <FaifoTable<AttributeRow>
                  columns={COLUMNS.map(({ key, sort }) => ({
                    key,
                    label: labels[key]!,
                    priority: key === 'name' || key === 'values' ? ('primary' as const) : undefined,
                    ...(key === 'valueCount' || key === 'usageCount'
                      ? { kind: 'number' as const, align: 'end' as const }
                      : {}),
                    cell: (row: AttributeRow) => cell(key, row),
                    ...(sort
                      ? {
                          sortHref: attributeHref(href(query), {
                            sort,
                            dir:
                              url.searchParams.get('sort') === sort && url.searchParams.get('dir') !== 'desc'
                                ? 'desc'
                                : null,
                            page: null,
                          }),
                          sortDirection:
                            url.searchParams.get('sort') === sort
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
      window.addEventListener(
        'popstate',
        () => store.navigate(attributeQuery(new URL(location.href)), 'none'),
        {
          signal: ctx.lifetime,
        },
      )
      window.addEventListener('online', () => store.retry(), { signal: ctx.lifetime })
      window.addEventListener('offline', () => store.retry(), { signal: ctx.lifetime })
      document.addEventListener(
        'faifo:records-changed',
        (event) => {
          const detail = (event as CustomEvent).detail
          if (!detail?.kind || String(detail.kind).startsWith('product.')) {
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
        <IslandRegion marker="attribute-footer">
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
const bundle = (props: AttributeProps) => {
  if (typeof window === 'undefined') return createBundle(props)
  if (!bundles.has(props.key)) bundles.set(props.key, { bundle: createBundle(props), refs: 0 })
  return bundles.get(props.key)!.bundle
}
export const attributeControls = (props: AttributeProps) => bundle(props).controls
export const attributeResults = (props: AttributeProps) => bundle(props).results
export const attributeFooter = (props: AttributeProps) => bundle(props).footer
