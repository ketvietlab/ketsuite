import { ConfirmDialog, attachClientModalInteractions } from 'faifo-design'
import { domHost, mount } from '@ketvietlab/ketjs-view'
import type { HostNode } from '@ketvietlab/ketjs-view'
import { nativeDraftMessages } from './native-draft-messages.ts'

const pending = new WeakMap<Document, Promise<boolean>>()

/** One disposable in-app question. The caller retains its draft and validates the departure identity. */
export function confirmNativeDraft(
  document: Document,
  message: string,
  signal: AbortSignal,
  intent: 'discard' | 'save' = 'discard',
): Promise<boolean> {
  const existing = pending.get(document)
  if (existing) return Promise.resolve(false)
  if (signal.aborted) return Promise.resolve(false)
  let resolve!: (accepted: boolean) => void
  const result = new Promise<boolean>((done) => {
    resolve = done
  })
  pending.set(document, result)
  const locale = new URL(document.location.href).searchParams.get('lang') ?? document.documentElement.lang
  const words = nativeDraftMessages[locale.startsWith('vi') ? 'vi' : 'en']
  const root = document.createElement('div')
  root.dataset.faifoDesign = ''
  document.body.append(root)
  const view = mount(domHost(document), root as unknown as HostNode, () => (
    <ConfirmDialog
      id="native-draft-confirm"
      mode="client"
      title={intent === 'save' ? words.saveTitle : words.title}
      message={message}
      closeHref="#"
      closeLabel={words.keep}
      confirmLabel={intent === 'save' ? words.save : words.discard}
      confirmVariant={intent === 'save' ? 'primary' : 'destructive'}
      confirmValue="native-draft-discard"
    />
  ))
  const interactions = attachClientModalInteractions(document)
  let settled = false
  const finish = (accepted: boolean) => {
    if (settled) return
    settled = true
    signal.removeEventListener('abort', abort)
    root.removeEventListener('click', click, true)
    interactions()
    view.dispose()
    root.remove()
    pending.delete(document)
    resolve(accepted)
  }
  const abort = () => finish(false)
  const click = (event: MouseEvent) => {
    const target = event.target instanceof Element ? event.target : null
    const accepted = !!target?.closest('button[value="native-draft-discard"]')
    if (
      !accepted &&
      !target?.closest('[data-ui="modal-close"], [data-ui="modal-backdrop"], [data-client-modal-close]')
    )
      return
    event.preventDefault()
    event.stopImmediatePropagation()
    finish(accepted)
  }
  root.addEventListener('click', click, true)
  signal.addEventListener('abort', abort, { once: true })
  return result
}
