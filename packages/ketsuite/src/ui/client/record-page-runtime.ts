// The state of one record page, on KetJS Store and Mirror.
//
// A record page that reads its context from a route hands this to its definition
// (`pageRuntime: () => createRecordPageRuntime({ kind })`). The record runtime keeps
// what it always owned: history, drafts, dialogs, commands and refusals. This owns the
// two things that are state rather than behaviour: the view state of the page and of
// its open dialog (a Store, one per mounted island) and the context the server answered
// (a Mirror reading, keyed by the whole request).
//
// The Mirror is private to the page: nothing is shared between two records or two
// viewers, and its key carries every company, branch and locale parameter of the read.
// An answer is stale as soon as it lands, so every read asks the server again while
// unchanged parts of the answer keep their identity.

import { createMirror, type Mirror } from '@ketvietlab/ketjs-view/mirror'
import { defineStore } from '@ketvietlab/ketjs-view/store'
import {
  EMPTY_VIEW_STATE,
  readRecordContextRoute,
  recordContextRequestHref,
  type RecordCallResult,
  type RecordContextEnvelope,
  type RecordPageRuntime,
} from './record-runtime.tsx'

type Envelope = RecordContextEnvelope<unknown>
type ContextKey = readonly [kind: string, href: string]
type ContextRequest = { key: ContextKey; signal: AbortSignal }
type Refusal = Extract<RecordCallResult, { ok: false }>

/** A refused read is a failed load to the Mirror; the runtime answers it as the refusal it was. */
class ContextRefusal extends Error {
  readonly result: Refusal

  constructor(result: Refusal) {
    super('The record context was refused')
    this.result = result
  }
}

const aborted = (message: string): DOMException => new DOMException(message, 'AbortError')

/** An absent record is `null`; anything else must be the envelope every context read returns. */
const parseEnvelope = (raw: unknown): Envelope | null => {
  if (raw === null) return null
  if (!raw || typeof raw !== 'object' || !('data' in raw) || !raw.data || typeof raw.data !== 'object')
    throw new Error('Invalid record context')
  return raw as Envelope
}

const recordPageStore = defineStore(
  'record.page',
  ({ kind }: { kind: string }, { mirror }: { mirror: Mirror }, use) => {
    // The caller's signal travels with the request, so abandoning a read also stops its fetch.
    const request = use.state<ContextRequest | null>(null)
    // Cleared view state is the runtime's one empty value, so clearing it again renders nothing.
    const view = use.state<Record<string, string>>(EMPTY_VIEW_STATE)
    const dialog = use.state<Record<string, string>>(EMPTY_VIEW_STATE)
    const context = use.own(
      mirror.read({
        key: () => request()?.key ?? null,
        load: async ([, href]: ContextKey, { signal }) => {
          const current = request.peek()
          if (current?.key[1] !== href) throw aborted('The record context request was superseded')
          const both = AbortSignal.any([signal, current.signal])
          // The binding starts a load when the key changes and `refetch()` supersedes it
          // before it reaches the network; only the load that is still wanted fetches.
          both.throwIfAborted()
          const result = await readRecordContextRoute<Envelope>(href, both)
          if (!result.ok) throw new ContextRefusal(result)
          return result.value
        },
        parse: parseEnvelope,
      }),
    )
    return {
      context,
      view,
      dialog,
      setView: use.action((values: Record<string, string>) => view.set(values)),
      setDialog: use.action((values: Record<string, string>) => dialog.set(values)),
      select: use.action((href: string, signal: AbortSignal) => request.set({ key: [kind, href], signal })),
      release: use.action((signal: AbortSignal) => {
        if (request()?.signal === signal) request.set(null)
      }),
    }
  },
)

export type RecordPageRuntimeOptions = {
  /** The record kind (`product.template`): it names the Mirror entry beside the request. */
  kind: string
}

/**
 * The Store and Mirror of one mounted record page. Call it from the definition's
 * `pageRuntime`, which the record runtime invokes once per island instance; nothing
 * loads before the island mounts, and everything is disposed with it.
 */
export const createRecordPageRuntime = <Data>({
  kind,
}: RecordPageRuntimeOptions): RecordPageRuntime<Data> => {
  const mirror = createMirror()
  const store = recordPageStore({ kind }, { mirror })
  return {
    viewState: Object.assign(() => store.view(), { set: store.setView }),
    dialogViewState: Object.assign(() => store.dialog(), { set: store.setDialog }),
    attach(lifetime) {
      mirror.attach(lifetime)
      store.attach(lifetime)
      lifetime.addEventListener(
        'abort',
        () => {
          store.dispose()
          mirror.dispose()
        },
        { once: true },
      )
    },
    async read(href, signal, query) {
      signal.throwIfAborted()
      const url = recordContextRequestHref(href, location.href, query)
      const release = () => store.release(signal)
      signal.addEventListener('abort', release, { once: true })
      try {
        store.select(url, signal)
        // Always ask again: a command may have changed the record since the last answer.
        await store.context.refetch()
        if (signal.aborted) throw aborted('The record context request was aborted')
        const error = store.context.error()
        if (error instanceof ContextRefusal) return error.result
        if (error) throw error
        return { ok: true, value: (store.context.data() as RecordContextEnvelope<Data> | undefined) ?? null }
      } finally {
        signal.removeEventListener('abort', release)
      }
    },
  }
}
