// The read behind a dashboard or analytical screen: one answer for one address.
//
// A dashboard has no paging, sorting or in-page query. Its address decides what it shows, and a
// change of address (a period, a grouping) is a navigation of the shell, which mounts the island
// again under a new key. So the store reads once, offers a retry, and reads again when a record
// it may count has changed; it holds no query of its own and nothing at module level.

import { signal } from '@ketvietlab/ketjs-view'

export type ScreenPhase = 'loading' | 'ready' | 'failed' | 'offline' | 'denied'

/** What the island needs of the browser; a test passes its own. */
export type ScreenBrowser = { fetch: typeof fetch; online: () => boolean }

export type ScreenAnswer<A> = { ok: boolean; value?: A }

export function createScreenRead<A>(options: {
  /** The read route, with the company, branch and language of the page. */
  source: string
  /** The screen's own address (path and query): the read route takes its filters from it. */
  href: string
  browser?: ScreenBrowser
}) {
  const value = signal<A | null>(null)
  const phase = signal<ScreenPhase>('loading')
  let sequence = 0
  let controller: AbortController | null = null
  let disposed = false
  const browser = options.browser
  const load = async () => {
    if (!browser || disposed) return
    controller?.abort()
    controller = new AbortController()
    const read = ++sequence
    if (!value()) phase.set('loading')
    try {
      const response = await browser.fetch(options.source, {
        method: 'POST',
        credentials: 'same-origin',
        signal: controller.signal,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ href: options.href }),
      })
      if (!response.ok) throw Object.assign(new Error('screen read failed'), { status: response.status })
      const reply = (await response.json()) as ScreenAnswer<A>
      if (read !== sequence || disposed) return
      if (!reply.ok || !reply.value) throw new Error('invalid screen response')
      value.set(reply.value)
      phase.set('ready')
    } catch (error) {
      if (read !== sequence || disposed || controller.signal.aborted) return
      const status = typeof error === 'object' && error !== null && 'status' in error ? error.status : 0
      phase.set(status === 401 || status === 403 ? 'denied' : browser.online() ? 'failed' : 'offline')
    }
  }
  return {
    value,
    phase,
    load,
    retry: () => {
      void load()
    },
    dispose: () => {
      disposed = true
      controller?.abort()
    },
  }
}

/** The browser as an island reads it; absent while the page is rendered on the server. */
export const windowBrowser = (): ScreenBrowser | undefined =>
  typeof window === 'undefined'
    ? undefined
    : { fetch: window.fetch.bind(window), online: () => navigator.onLine }
