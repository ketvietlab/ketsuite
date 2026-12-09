// The product list's store: the query in the URL, the answer read for it, the selection and
// the dialog that asks before a bulk archive or delete. The three islands (controls, results,
// footer) draw from it and share it by the island key; nothing here is module state.
import { batch, effect, signal } from '@ketvietlab/ketjs-view'
import {
  createSearchFilterView,
  rememberRowAnchor,
  restoreRowAnchor,
  rowAnchorHref,
  takeRowAnchor,
} from 'faifo-design'
import type { SearchFilterApplyInput } from 'faifo-design'
import { createBulkConfirm } from './bulk/confirm.ts'
import type { BulkAction } from './bulk/confirm.ts'
import { createWording } from './present.ts'
import { PRODUCT_LIST_PATH, RETRY_ID, SEARCH_ID } from './paths.ts'
import { pageNumberOf } from './query.ts'
import { FunctionError, callFunction } from './rpc.ts'
import { configStructure, productSearchConfig, structureOf } from './search-bar.ts'
import type { ListPhase, ProductListAnswer, ProductListProps, ProductListRow } from './types.ts'

const CACHE_SIZE = 20
const DIM_AFTER = 150

export const createListStore = (props: ProductListProps, release: () => void) => {
  const wording = createWording(props)
  const href = signal(props.href)
  const result = signal<ProductListAnswer | null>(null)
  const phase = signal<ListPhase>('loading')
  const dimmed = signal(false)
  const selection = signal<{ ids: string[]; anchor: string | null }>({ ids: [], anchor: null })
  const confirming = signal<BulkAction | null>(null)
  const currentRow = signal<string | undefined>(undefined)
  const missingRow = signal(false)
  const bulkError = signal<BulkAction | null>(null)
  const confirm = createBulkConfirm(confirming)

  const cache = new Map<string, ProductListAnswer>()
  const run = {
    controller: undefined as AbortController | undefined,
    lifetime: undefined as AbortSignal | undefined,
    root: undefined as HTMLElement | undefined,
    dimTimer: undefined as ReturnType<typeof setTimeout> | undefined,
    sequence: 0,
    anchor: null as ReturnType<typeof takeRowAnchor>,
    structure: configStructure(props.search),
    /** The entry the reader's typing pushed: later keystrokes replace it, so Back skips them. */
    typing: false,
  }

  const remember = (key: string, answer: ProductListAnswer) => {
    cache.delete(key)
    cache.set(key, answer)
    if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!)
  }

  const load = async () => {
    run.controller?.abort()
    const controller = new AbortController()
    run.controller = controller
    const identity = ++run.sequence
    const asked = href()
    const cached = cache.get(asked)
    batch(() => {
      if (cached) result.set(cached)
      phase.set('loading')
    })
    clearTimeout(run.dimTimer)
    // A cached page is on screen at once and read again behind it, undimmed.
    if (!cached) run.dimTimer = setTimeout(() => identity === run.sequence && dimmed.set(true), DIM_AFTER)
    try {
      const answer = await callFunction<ProductListAnswer>(
        props.read,
        { href: asked, pageSize: props.pageSize, timezone: props.timezone },
        controller.signal,
      )
      if (identity !== run.sequence || run.lifetime?.aborted) return
      remember(asked, answer)
      const kept = new Set(answer.rows.map((row) => row.id))
      batch(() => {
        // A page past the end comes back clamped; the URL says so without a new entry.
        if (answer.page !== pageNumberOf(asked) && !answer.groups) {
          const corrected = `${answer.href}${location.hash}`
          history.replaceState(history.state, '', corrected)
          href.set(answer.href)
          remember(answer.href, answer)
        }
        result.set(answer)
        selection.set({ ids: selection().ids.filter((id) => kept.has(id)), anchor: selection().anchor })
        dimmed.set(false)
        phase.set('ready')
      })
      const config = productSearchConfig(props.search, answer.query, answer.favorites, answer.href)
      run.structure = configStructure(config)
      search.update?.({ id: SEARCH_ID, config })
      if (run.anchor && run.root)
        requestAnimationFrame(() => {
          if (run.anchor && run.root) missingRow.set(!restoreRowAnchor(run.root, run.anchor))
          run.anchor = null
        })
    } catch (error) {
      if (controller.signal.aborted || identity !== run.sequence || run.lifetime?.aborted) return
      batch(() => {
        dimmed.set(false)
        phase.set(
          error instanceof FunctionError && error.status === 403
            ? 'denied'
            : typeof navigator !== 'undefined' && !navigator.onLine
              ? 'offline'
              : 'failed',
        )
      })
    } finally {
      if (identity === run.sequence) clearTimeout(run.dimTimer)
    }
  }

  const navigate = (next: string, mode: 'push' | 'replace' = 'push') => {
    if (mode === 'push') run.typing = false
    batch(() => {
      selection.set({ ids: [], anchor: null })
      currentRow.set(undefined)
      missingRow.set(false)
      bulkError.set(null)
      href.set(next)
    })
    run.anchor = null
    if (mode === 'replace') history.replaceState(history.state, '', next)
    else history.pushState(null, '', next)
    void load()
  }

  const search = createSearchFilterView(
    {
      id: SEARCH_ID,
      config: { ...props.search, capabilities: { ...props.search.capabilities, favorites: false } },
    },
    {
      apply: async (input: SearchFilterApplyInput, signal: AbortSignal) => {
        const answer = await callFunction<{ href: string }>(
          String(props.search.manager?.applyFunction ?? 'product_backend.applySearchFilter'),
          { ...input, ...(props.search.manager?.applyInput ?? {}), returnTo: href() },
          signal,
        )
        if (signal.aborted) return
        const typed = structureOf(input) === run.structure
        navigate(answer.href, typed && run.typing ? 'replace' : 'push')
        run.typing = typed
      },
    },
  )

  /** The page of a row, whose way back names the row so the list returns to it. */
  const recordHref = (row: ProductListRow) => {
    const url = new URL(`${PRODUCT_LIST_PATH}/${encodeURIComponent(row.id)}`, 'http://ket.local')
    if (wording.lang === 'en') url.searchParams.set('lang', 'en')
    url.searchParams.set('returnTo', rowAnchorHref(href(), row.id))
    return `${url.pathname}${url.search}`
  }

  /** The routes a list link may follow in place; a record modal over the list is the shell's. */
  const staysInList = (next: URL) => next.pathname === PRODUCT_LIST_PATH && !next.searchParams.has('record')

  /** The results island's lifetime: the history, a saved record and the network coming back. */
  const start = (context: { root: unknown; lifetime: AbortSignal }, onClick: (event: Event) => void) => {
    const active = context.lifetime
    run.lifetime = active
    run.root = context.root as unknown as HTMLElement
    run.anchor = takeRowAnchor()
    currentRow.set(run.anchor?.id)
    // A fragment mounts before the shell updates location.href. Start from the
    // list's own URL so reads and bulk returns cannot inherit the previous record.
    const url = new URL(props.href, location.href)
    if (['delete', 'archive'].includes(url.searchParams.get('bulkError') ?? '')) {
      bulkError.set(url.searchParams.get('bulkError') === 'archive' ? 'archive' : 'delete')
      url.searchParams.delete('bulkError')
      if (new URL(location.href).pathname === url.pathname)
        history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`)
    }
    href.set(`${url.pathname}${url.search}`)
    run.root.addEventListener('click', onClick, { signal: active })
    document.addEventListener(
      'ket:popstate',
      (event) => {
        const next = new URL(location.href)
        if (!staysInList(next)) return
        if (document.querySelector('[data-ui="modal-layer"][data-route-modal="true"]')) return
        event.preventDefault()
        if (confirming()) confirm.close()
        run.typing = false
        batch(() => {
          selection.set({ ids: [], anchor: null })
          href.set(`${next.pathname}${next.search}`)
        })
        void load()
      },
      { signal: active },
    )
    // A saved record: the list reads itself again, so the shell need not re-fetch the page.
    document.addEventListener(
      'faifo:records-changed',
      (event) => {
        event.preventDefault()
        void load()
      },
      { signal: active },
    )
    window.addEventListener(
      'online',
      () => {
        if (phase() === 'offline') void load()
      },
      { signal: active },
    )
    // The table writes a row box's `checked` as an attribute, which no longer drives a box the
    // user has ticked. When a new query or a back step clears the selection the rows may stay in
    // place, so their boxes are set from the store here: a box never shows a row as chosen that
    // the bulk bar does not count.
    const syncBoxes = () => {
      const chosen = new Set(selection().ids)
      for (const box of run.root?.querySelectorAll<HTMLInputElement>('[data-ui="ft-row-select"]') ?? []) {
        const id = box.closest<HTMLElement>('[data-ui="ft-row"]')?.dataset['row']
        if (id !== undefined && box.checked !== chosen.has(id)) box.checked = chosen.has(id)
      }
      for (const all of run.root?.querySelectorAll<HTMLInputElement>('[data-ui="ft-select-all"]') ?? []) {
        if (!chosen.size) all.checked = false
      }
    }
    const stopSync = effect(() => {
      selection()
      result()
      queueMicrotask(syncBoxes)
      requestAnimationFrame(syncBoxes)
    })
    active.addEventListener('abort', stopSync, { once: true })
    void load()
  }

  const stop = () => {
    run.controller?.abort()
    clearTimeout(run.dimTimer)
    run.sequence++
    release()
  }

  /** Every link in the list stays in it; a row's link leaves for its page and is remembered. */
  const onClick = (event: Event) => {
    const target = event.target as Element
    if (target.closest(`#${RETRY_ID}`)) {
      void load()
      return
    }
    if (
      confirming() &&
      target.closest('[data-ui="modal-close"], [data-ui="modal-backdrop"], [data-client-modal-close]')
    ) {
      event.preventDefault()
      confirm.close()
      return
    }
    const link = target.closest<HTMLAnchorElement>('a[href]')
    const mouse = event as MouseEvent
    if (!link || mouse.metaKey || mouse.ctrlKey || mouse.shiftKey || mouse.altKey || mouse.button !== 0)
      return
    const next = new URL(link.href, location.href)
    if (next.origin !== location.origin) return
    if (next.pathname.startsWith(`${PRODUCT_LIST_PATH}/`)) {
      rememberRowAnchor(link)
      return
    }
    if (!staysInList(next)) return
    // preventDefault alone keeps the shell from following the link; the click
    // still bubbles so the document closes an open filter popover or menu.
    event.preventDefault()
    navigate(`${next.pathname}${next.search}`)
  }

  return {
    props,
    wording,
    href,
    result,
    phase,
    dimmed,
    selection,
    confirming,
    currentRow,
    missingRow,
    bulkError,
    confirm,
    search,
    load,
    navigate,
    recordHref,
    start,
    stop,
    onClick,
  }
}

export type ListStore = ReturnType<typeof createListStore>
