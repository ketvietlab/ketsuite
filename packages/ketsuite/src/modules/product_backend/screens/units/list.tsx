// The Units of measure list (`/admin/product/uoms`): three islands over one paged store and
// one read, `product_backend.searchUnits`. The server renders the frame and the loading state;
// the first client render is the same markup, then the store reads the first page. The URL is
// the list's only state: `q`, `status`, `kind`, `page`, and `closed` for a folded family.
import type { IslandController } from '@ketvietlab/ketjs-view'
import { Badge, Button, FaifoTable, Inline, ListChrome, Menu, Notice, Stack, Text } from 'faifo-design'
import type { JSXChild } from '@ketvietlab/ketjs-view'
import { IslandRegion, PoliteStatus } from '../../../../ui/client/island-markup.tsx'
import { createPagedCollectionStore } from '../../../../ui/client/paged-collection-store.ts'
import { formatNumber } from '../../../../ui/number-format.ts'
import type { UnitKind } from '../../units.ts'
import { UNIT_PATH } from './paths.ts'
import { unitHref, unitQuery } from './query.ts'
import type { UnitListAnswer, UnitListQuery, UnitListRow, UnitProps } from './types.ts'

const fill = (text: string, values: Record<string, string>): string =>
  text.replace(/\{(\w+)\}/gu, (_, key: string) => values[key] ?? '')

function createBundle(props: UnitProps) {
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
  const labels = props.labels
  const lang = props.lang
  const number = (value: number | string) => formatNumber(lang, value, 3)
  /** The query as an address: the folded families ride along in its href. */
  const href = (q: UnitListQuery) =>
    unitHref(q.href, {
      q: q.q || null,
      status: q.status === 'active' ? null : q.status,
      kind: q.kind === 'all' ? null : q.kind,
      page: q.page > 1 ? String(q.page) : null,
    })
  const range = (answer: UnitListAnswer) => {
    if (!answer.total) return fill(labels.announceNone!, {})
    const from = (answer.page - 1) * answer.query.pageSize + 1
    const to = Math.min(answer.page * answer.query.pageSize, answer.total)
    return fill(labels.announce!, { from: number(from), to: number(to), total: number(answer.total) })
  }
  const store = createPagedCollectionStore<UnitListQuery, UnitListAnswer>({
    source: props.source,
    query: props.query,
    href,
    announce: range,
    browser,
  })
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
    if (target?.closest('#unit-retry')) {
      event.preventDefault()
      store.retry()
      return
    }
    const link = target?.closest<HTMLAnchorElement>('a[href]')
    if (!link || link.target || link.hasAttribute('download')) return
    const next = new URL(link.href),
      current = new URL(location.href)
    // A unit's record is the shell's record runtime to open; other pages are the shell's.
    if (
      next.origin !== current.origin ||
      next.pathname !== UNIT_PATH ||
      ['record', 'create', 'dialog'].some((key) => next.searchParams.has(key)) ||
      ['lang', 'company', 'branch'].some(
        (key) => next.searchParams.get(key) !== current.searchParams.get(key),
      )
    )
      return
    // preventDefault alone keeps the shell away; the click still reaches open popups.
    event.preventDefault()
    store.navigate(unitQuery(next))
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

  const kindLabel = (kind: UnitKind): string =>
    kind === 'reference' ? labels.kindReference! : kind === 'derived' ? labels.kindDerived! : labels.kindAll!
  // A choice, not a toggle: a menu whose trigger names the kind in force.
  const kindMenu = (query: UnitListQuery): JSXChild =>
    Menu({
      id: 'product-uom-kind',
      label: `${labels.kind}: ${kindLabel(query.kind)}`,
      size: 'compact',
      selectionMode: 'single',
      count: query.kind === 'all' ? 0 : 1,
      items: (['all', 'reference', 'derived'] as const).map((kind) => ({
        id: kind,
        label: kindLabel(kind),
        href: unitHref(href(query), { kind: kind === 'all' ? null : kind }),
        checked: kind === query.kind,
      })),
    })

  const controls: IslandController = {
    view: () => {
      const query = store.query(),
        url = new URL(href(query), 'http://ket.local'),
        answer = store.value()
      const counted = answer && !failed() ? answer.counts : null
      return (
        <IslandRegion marker="unit-controls">
          {ListChrome({
            search: {
              id: 'unit-search',
              action: UNIT_PATH,
              name: 'q',
              value: query.q,
              label: labels.search!,
              placeholder: labels.searchPlaceholder!,
              submitLabel: labels.searchSubmit!,
              hidden: Object.fromEntries(
                ['lang', 'company', 'branch', 'status', 'kind'].flatMap((key) =>
                  url.searchParams.has(key) ? [[key, url.searchParams.get(key)!]] : [],
                ),
              ),
            },
            filtersLabel: labels.status,
            filterMenus: kindMenu(query),
            facets: (['active', 'archived', 'all'] as const).map((key) => ({
              id: key,
              label: labels[key]!,
              href: unitHref(href(query), { status: key === 'active' ? null : key }),
              active: query.status === key,
              ...(counted ? { count: key === 'all' ? counted.active + counted.archived : counted[key] } : {}),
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
          if (input instanceof HTMLInputElement && input.id === 'unit-search') store.search(input.value)
        },
        { signal: ctx.lifetime },
      )
      root.addEventListener(
        'submit',
        (event) => {
          const form = event.target
          if (!(form instanceof HTMLFormElement) || !form.querySelector('#unit-search')) return
          event.preventDefault()
          store.navigate(
            unitQuery(
              new URL(
                unitHref(href(store.query()), { q: String(new FormData(form).get('q') ?? '') || null }),
                location.href,
              ),
            ),
          )
        },
        { signal: ctx.lifetime },
      )
    },
  }

  const conversion = (row: UnitListRow): string =>
    row.referenceId
      ? `1 ${row.name} = ${number(Number(row.factor))} ${row.reference ?? ''}`.trim()
      : labels.reference!

  const table = (answer: UnitListAnswer | null, query: UnitListQuery): JSXChild => {
    const closed = new Set(new URL(href(query), 'http://ket.local').searchParams.getAll('closed'))
    // Families stay together on the page; a family header folds its units away.
    const families = new Map<string, { label: string; rows: UnitListRow[] }>()
    for (const row of answer?.rows ?? []) {
      const family = families.get(row.familyId) ?? { label: row.family, rows: [] }
      family.rows.push(row)
      families.set(row.familyId, family)
    }
    return (
      <FaifoTable<UnitListRow>
        columns={[
          {
            key: 'name',
            label: labels.name!,
            priority: 'primary' as const,
            width: 'medium' as const,
            cell: (row: UnitListRow) =>
              row.locked
                ? Inline({
                    gap: 'compact',
                    blockAlign: 'center',
                    items: [row.name, Badge({ label: labels.locked!, tone: 'info', size: 'small' })],
                  })
                : row.name,
          },
          { key: 'conversion', label: labels.conversion!, cell: conversion },
          {
            key: 'root',
            label: labels.root!,
            align: 'end' as const,
            kind: 'number' as const,
            priority: 'tertiary' as const,
            cell: (row: UnitListRow) => (row.referenceId ? `${number(row.rootQuantity)} ${row.family}` : '—'),
          },
          {
            key: 'products',
            label: labels.products!,
            align: 'end' as const,
            kind: 'number' as const,
            cell: (row: UnitListRow) => number(row.products),
          },
          {
            key: 'packagings',
            label: labels.packagings!,
            align: 'end' as const,
            kind: 'number' as const,
            priority: 'tertiary' as const,
            cell: (row: UnitListRow) => number(row.packagings),
          },
          {
            key: 'state',
            label: labels.state!,
            kind: 'status' as const,
            cell: (row: UnitListRow) =>
              Badge({
                label: row.active ? labels.active! : labels.archived!,
                tone: row.active ? 'positive' : 'neutral',
                size: 'small',
              }),
          },
        ]}
        rows={answer?.rows ?? []}
        id={(row) => row.id}
        rowHref={(row) => row.editHref}
        responsive="stack"
        busy={store.dimmed()}
        loading={!answer && !failed() ? { rows: 6 } : undefined}
        groups={
          answer?.rows.length
            ? [...families].map(([id, family]) => {
                const open = !closed.has(id)
                return {
                  id,
                  label: family.label,
                  count: family.rows.length,
                  open,
                  href: unitHref(href(query), {
                    closed: open ? [...closed, id] : [...closed].filter((one) => one !== id),
                    page: query.page > 1 ? String(query.page) : null,
                  }),
                  rows: open ? family.rows : [],
                }
              })
            : undefined
        }
        labels={{
          ...labels,
          ...(answer && !answer.isEmpty
            ? { empty: labels.noMatches!, emptyHint: labels.noMatchesHint! }
            : {}),
        }}
      />
    )
  }

  const results: IslandController = {
    view: () => {
      const answer = store.value(),
        query = store.query(),
        phase = store.phase()
      return (
        <IslandRegion marker="unit-results" busy={phase === 'loading'}>
          <Stack
            items={[
              failed() ? (
                <Notice
                  tone={phase === 'denied' ? 'warning' : 'danger'}
                  title={
                    phase === 'denied'
                      ? labels.deniedTitle!
                      : phase === 'offline'
                        ? labels.offline!
                        : labels.loadError!
                  }
                  message={phase === 'denied' ? labels.deniedMessage! : labels.retryHint!}
                  actions={
                    phase === 'denied' ? undefined : (
                      <Button id="unit-retry" label={labels.retry!} variant="secondary" />
                    )
                  }
                />
              ) : null,
              phase === 'denied' || (failed() && !answer) ? null : table(answer, query),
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
      window.addEventListener('popstate', () => store.navigate(unitQuery(new URL(location.href)), 'none'), {
        signal: ctx.lifetime,
      })
      window.addEventListener('online', () => store.retry(), { signal: ctx.lifetime })
      window.addEventListener('offline', () => store.retry(), { signal: ctx.lifetime })
      // A saved unit: the list reads itself again, so the shell need not re-fetch the page.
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
        <IslandRegion marker="unit-footer">
          {answer && !failed() && answer.pages > 1
            ? ListChrome({
                pager: {
                  label: labels.pager!,
                  summary: `${answer.page} / ${answer.pages}`,
                  previousHref: answer.previous ?? null,
                  nextHref: answer.next ?? null,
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
const bundle = (props: UnitProps) => {
  if (typeof window === 'undefined') return createBundle(props)
  if (!bundles.has(props.key)) bundles.set(props.key, { bundle: createBundle(props), refs: 0 })
  return bundles.get(props.key)!.bundle
}
export const unitControls = (props: UnitProps) => bundle(props).controls
export const unitResults = (props: UnitProps) => bundle(props).results
export const unitFooter = (props: UnitProps) => bundle(props).footer
