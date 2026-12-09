// The Variants list (`/admin/product/variants`): three islands over one paged read,
// `stock_backend.searchProductVariants` where stock answers, `product_backend.searchVariants`
// otherwise (design system: "Collections are client islands").
//
// The server renders the frame and the loading state; the first client render is the same
// markup, so hydration adopts it, and the results island then reads the first page. The query
// lives in the URL: following a facet, a menu choice, a sort header or the pager, or searching,
// is a `pushState` and one read, never a page load. Typing filters after a pause: the first
// pause pushes, later ones replace, so Back returns to the list as it was before the search.
// A row opens the page of the product the SKU belongs to, with a way back that names the row.

import { signal } from '@ketvietlab/ketjs-view'
import type { IslandController } from '@ketvietlab/ketjs-view'
import { Button, Notice, Stack, Text, rememberRowAnchor, restoreRowAnchor, takeRowAnchor } from 'faifo-design'
import { IslandRegion, PoliteStatus } from '../../../../ui/client/island-markup.tsx'
import { createPagedCollectionStore } from '../../../../ui/client/paged-collection-store.ts'
import { formatNumber } from '../../../../ui/number-format.ts'
import { variantControls, variantPager } from './controls.tsx'
import { TEMPLATE_PATH, VARIANT_LIST_PATH } from './paths.ts'
import { isListAddress, variantQuery, variantQueryHref } from './query.ts'
import { variantBody } from './table.tsx'
import type { VariantAnswer, VariantListProps, VariantListQuery } from './types.ts'

const RETRY_ID = 'variants-retry'

const fill = (text: string, values: Record<string, string>): string =>
  text.replace(/\{(\w+)\}/gu, (_, key: string) => values[key] ?? '')

function createBundle(props: VariantListProps) {
  const browser =
    typeof window === 'undefined'
      ? undefined
      : {
          href: () => location.href,
          online: () => navigator.onLine,
          fetch: ((input, init) => globalThis.fetch(input, init)) as typeof fetch,
          push: (href: string) => history.pushState(history.state, '', href),
          replace: (href: string) => history.replaceState(history.state, '', href),
        }
  const { labels, lang, href: base } = props
  const number = (value: number) => formatNumber(lang, value, 3)
  const announce = (answer: VariantAnswer): string => {
    if (!answer.total) return labels.announceNone
    const from = (answer.page - 1) * answer.query.pageSize + 1
    const to = Math.min(answer.page * answer.query.pageSize, answer.total)
    return fill(labels.announce, { from: number(from), to: number(to), total: number(answer.total) })
  }
  const store = createPagedCollectionStore<VariantListQuery, VariantAnswer>({
    source: `/_ket/fn/${encodeURIComponent(props.read)}`,
    query: props.query,
    href: (query) => variantQueryHref(base, query),
    announce,
    browser,
  })
  const missingRow = signal(false)
  let anchor: ReturnType<typeof takeRowAnchor> = null
  const context = () => ({ base, lang, labels, query: store.query() })
  // After a failure the figures are not known; a stale count would read as current.
  const counted = () => {
    const answer = store.value()
    return answer && (store.phase() === 'ready' || store.phase() === 'loading') ? answer : null
  }
  const open = (next: URL) => {
    missingRow.set(false)
    anchor = null
    store.navigate(variantQuery(next, props.query.pageSize))
  }
  const click = (event: MouseEvent) => {
    if (
      event.defaultPrevented ||
      event.button > 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return
    const target = event.target as Element | null
    if (target?.closest?.(`#${RETRY_ID}`)) {
      event.preventDefault()
      store.retry()
      return
    }
    const link = target?.closest?.<HTMLAnchorElement>('a[href]')
    if (!link || link.target || link.hasAttribute('download')) return
    const next = new URL(link.href),
      current = new URL(location.href)
    if (next.origin !== current.origin) return
    // A row opens its product's page, which is the shell's to load; it remembers the row.
    if (next.pathname.startsWith(`${TEMPLATE_PATH}/`)) {
      rememberRowAnchor(link)
      return
    }
    if (
      next.pathname !== VARIANT_LIST_PATH ||
      !isListAddress(next) ||
      ['lang', 'company', 'branch'].some(
        (key) => next.searchParams.get(key) !== current.searchParams.get(key),
      )
    )
      return
    // preventDefault alone keeps the shell away; the click still reaches open popups.
    event.preventDefault()
    open(next)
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
  const onList = (form: HTMLFormElement) => new URL(form.action, location.href).pathname === VARIANT_LIST_PATH

  const controls: IslandController = {
    view: () => (
      <IslandRegion marker="product-variant-controls">
        {variantControls({ ...context(), answer: counted() })}
      </IslandRegion>
    ),
    mount: (ctx) => {
      hold(ctx)
      const root = ctx.root as unknown as HTMLElement
      // Typing filters after a pause; the text stays in the field, the URL follows it.
      root.addEventListener(
        'input',
        (event) => {
          const field = event.target as HTMLInputElement | null
          if (field?.name === 'q' && field.form && onList(field.form)) store.search(field.value.trim())
        },
        { signal: ctx.lifetime },
      )
      root.addEventListener(
        'submit',
        (event) => {
          const form = event.target as HTMLFormElement | null
          if (!form?.action || !onList(form)) return
          event.preventDefault()
          store.navigate({ ...store.query(), q: String(new FormData(form).get('q') ?? '').trim(), page: 1 })
        },
        { signal: ctx.lifetime },
      )
    },
  }

  const results: IslandController = {
    view: () => {
      const phase = store.phase()
      const answer = phase === 'denied' ? null : store.value()
      const notices =
        phase === 'failed' || phase === 'offline'
          ? [
              <Notice
                tone={phase === 'failed' ? 'danger' : 'warning'}
                title={phase === 'failed' ? labels.loadError! : labels.offline}
                message={labels.retryHint}
                actions={<Button id={RETRY_ID} label={labels.retry!} type="button" variant="secondary" />}
              />,
            ]
          : []
      return (
        <IslandRegion marker="product-variant-results">
          <Stack
            items={[
              ...notices,
              ...(missingRow() ? [<Notice tone="info" title={labels.missingRow} message="" />] : []),
              ...variantBody(
                { ...context(), currentRow: store.currentRow(), busy: store.dimmed() },
                answer,
                phase,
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
      anchor = takeRowAnchor()
      store.currentRow.set(anchor?.id ?? null)
      document.addEventListener(
        'ket:popstate',
        (event) => {
          const next = new URL(location.href)
          if (!isListAddress(next)) return
          event.preventDefault()
          missingRow.set(false)
          anchor = null
          store.navigate(variantQuery(next, props.query.pageSize), 'none')
        },
        { signal: ctx.lifetime },
      )
      document.addEventListener(
        'faifo:records-changed',
        (event) => {
          event.preventDefault()
          store.invalidate()
        },
        { signal: ctx.lifetime },
      )
      window.addEventListener('online', () => store.phase() === 'offline' && store.retry(), {
        signal: ctx.lifetime,
      })
      void store.load().then(() => {
        if (!anchor || ctx.lifetime.aborted) return
        requestAnimationFrame(() => {
          if (anchor) missingRow.set(!restoreRowAnchor(ctx.root as unknown as HTMLElement, anchor))
          anchor = null
        })
      })
    },
  }

  const footer: IslandController = {
    view: () => {
      const answer = store.phase() === 'denied' ? null : store.value()
      return (
        <IslandRegion marker="product-variant-footer">
          {answer && answer.pages > 1 ? variantPager({ ...context(), answer: null }, answer) : null}
        </IslandRegion>
      )
    },
    mount: hold,
  }
  return { controls, results, footer, dispose: () => store.dispose() }
}

const bundles = new Map<string, { bundle: ReturnType<typeof createBundle>; refs: number }>()
const bundle = (props: VariantListProps) => {
  if (typeof window === 'undefined') return createBundle(props)
  if (!bundles.has(props.key)) bundles.set(props.key, { bundle: createBundle(props), refs: 0 })
  return bundles.get(props.key)!.bundle
}
export const variantControlsView = (props: VariantListProps) => bundle(props).controls
export const variantResultsView = (props: VariantListProps) => bundle(props).results
export const variantFooterView = (props: VariantListProps) => bundle(props).footer
