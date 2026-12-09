// The island of a dashboard or analytical screen: it reads the answer for its address and draws
// it, and says what it is doing while it waits, when it cannot read and when the reader may not.
//
// The server renders the frame, the title and this island in its loading state; everything the
// screen counts arrives through the read. State lives in the controller this function returns,
// created per island: nothing here is held at module level.

import type { Translator } from '@ketvietlab/ketjs'
import type { IslandController, JSXChild } from '@ketvietlab/ketjs-view'
import { Button, Notice } from 'faifo-design'
import { loadingState } from '../state.tsx'
import { IslandRegion } from './island-markup.tsx'
import { messageTranslator } from './message-translator.ts'
import { createScreenRead, windowBrowser } from './screen-read.ts'

/** What the server gives a screen island: where to read, for which address, and what to say first. */
export type ScreenProps = {
  key: string
  lang: 'vi' | 'en'
  source: string
  href: string
  labels: { loading: string; loadError: string; offline: string; denied: string; retry: string }
}

/** An answer carries the messages the screen translates with. */
export type ScreenValue = { lang: 'vi' | 'en'; messages: Record<string, string> }

export function screenIsland<A extends ScreenValue>(
  props: ScreenProps,
  options: {
    /** `data-<marker>` on the region, for tests and the runtime. */
    marker: string
    /** The screen once its answer is in. */
    body: (_: Translator, answer: A) => JSXChild
    /** A changed record of one of these kinds (a prefix) makes the screen read again. */
    kinds: readonly string[]
  },
): IslandController {
  const store = createScreenRead<A>({ source: props.source, href: props.href, browser: windowBrowser() })
  const labels = props.labels
  return {
    view: () => {
      const answer = store.value(),
        phase = store.phase()
      const failed = phase === 'failed' || phase === 'offline' || phase === 'denied'
      return (
        <IslandRegion marker={options.marker} busy={phase === 'loading'}>
          {failed ? (
            <Notice
              tone={phase === 'denied' ? 'warning' : 'danger'}
              title={labels[phase === 'denied' ? 'denied' : phase === 'offline' ? 'offline' : 'loadError']}
              message=""
              actions={
                phase === 'denied' ? undefined : (
                  <Button id={`${options.marker}-retry`} label={labels.retry} variant="secondary" />
                )
              }
            />
          ) : answer ? (
            options.body(messageTranslator(answer.messages, answer.lang), answer)
          ) : (
            loadingState(labels.loading, 6)
          )}
        </IslandRegion>
      )
    },
    mount: (ctx) => {
      const root = ctx.root as unknown as HTMLElement
      root.addEventListener(
        'click',
        (event) => {
          const target = event.target instanceof Element ? event.target : null
          if (!target?.closest(`#${options.marker}-retry`)) return
          event.preventDefault()
          store.retry()
        },
        { signal: ctx.lifetime },
      )
      window.addEventListener('online', () => store.retry(), { signal: ctx.lifetime })
      document.addEventListener(
        'faifo:records-changed',
        (event) => {
          const kind = (event as CustomEvent).detail?.kind
          if (kind && !options.kinds.some((prefix) => String(kind).startsWith(prefix))) return
          // This screen reads again by itself; the shell need not fetch the fragment a second time.
          event.preventDefault()
          store.retry()
        },
        { signal: ctx.lifetime },
      )
      ctx.lifetime.addEventListener('abort', () => store.dispose(), { once: true })
      void store.load()
    },
  }
}
