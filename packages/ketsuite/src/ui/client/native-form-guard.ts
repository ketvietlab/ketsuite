import type { BrowserNavigation } from '@ketvietlab/ketjs'
import { confirmNativeDraft } from './native-draft-confirm.tsx'

/** Full-page native forms: the server owns draft values and the host owns navigation. */
export const nativeFormValues = (form: HTMLFormElement): string =>
  JSON.stringify(
    Array.from(form.elements).flatMap<unknown>((element) => {
      if (!['INPUT', 'SELECT', 'TEXTAREA'].includes(element.tagName)) return []
      const field = element as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
      if (!field.name) return []
      if (field.type === 'checkbox' || field.type === 'radio')
        return [[field.name, field.value, (field as HTMLInputElement).checked]]
      if (field.type === 'select-multiple')
        return [
          [
            field.name,
            Array.from((field as HTMLSelectElement).selectedOptions).map((option) => option.value),
          ],
        ]
      return [[field.name, field.value]]
    }),
  )

type DraftBaseline = { values: string; initialDraft: boolean; url: string; state: unknown }
type GuardOptions = {
  navigation?: Pick<BrowserNavigation, 'navigate'>
  ask?: (message: string) => Promise<boolean>
}
export const installNativeFormGuard = (
  document: Document,
  lifetime: AbortSignal,
  options: GuardOptions = {},
): (() => void) => {
  const baselines = new WeakMap<HTMLFormElement, DraftBaseline>()
  let approvedUnload = false
  let pending = false
  let approvedSubmit: HTMLFormElement | null = null
  const forms = () =>
    [...document.querySelectorAll<HTMLFormElement>('form[data-unsaved-prompt]')].filter(
      (form) => !form.closest('[role="dialog"]'),
    )
  const capture = () => {
    for (const form of forms())
      if (!baselines.has(form))
        baselines.set(form, {
          values: nativeFormValues(form),
          initialDraft: form.dataset.initialDraft === 'true',
          url: location.href,
          state: history.state,
        })
  }
  capture()
  const observer = new MutationObserver(capture)
  observer.observe(document.body, { childList: true, subtree: true })
  const draft = () =>
    forms().find((form) => {
      const baseline = baselines.get(form)
      return baseline && (baseline.initialDraft || nativeFormValues(form) !== baseline.values)
    })
  const navigate = (href: string, replace = false) => {
    if (options.navigation && new URL(href, location.href).origin === new URL(location.href).origin)
      void options.navigation.navigate(href, { replace, fallback: 'reload', signal: lifetime }).catch(() => {
        approvedUnload = false
      })
    else if (replace) location.replace(href)
    else location.assign(href)
  }
  const ask = (form: HTMLFormElement, proceed: () => void) => {
    if (pending || lifetime.aborted) return
    pending = true
    const identity = nativeFormValues(form),
      from = location.href
    void (
      options.ask?.(form.dataset.unsavedPrompt ?? '') ??
      confirmNativeDraft(document, form.dataset.unsavedPrompt ?? '', lifetime)
    ).then(
      (accepted) => {
        pending = false
        // A reply belongs to this form, its exact draft and location, never a later screen.
        if (
          !accepted ||
          lifetime.aborted ||
          form.isConnected === false ||
          nativeFormValues(form) !== identity ||
          location.href !== from
        )
          return
        approvedUnload = true
        proceed()
      },
      () => {
        pending = false
      },
    )
  }
  const prevent = (event: Event) => {
    event.preventDefault()
    event.stopPropagation()
  }
  document.addEventListener(
    'click',
    (event) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return
      const anchor =
        event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null
      if (!anchor || anchor.hasAttribute('download') || (anchor.target && anchor.target !== '_self')) return
      const target = new URL(anchor.href, location.href),
        current = new URL(location.href)
      if (
        target.origin === current.origin &&
        target.pathname === current.pathname &&
        target.search === current.search
      )
        return
      const form = draft()
      if (!form) return
      prevent(event)
      ask(form, () => navigate(target.href))
    },
    { capture: true, signal: lifetime },
  )
  document.addEventListener(
    'submit',
    (event) => {
      if (event.defaultPrevented) return
      if (approvedSubmit && event.target === approvedSubmit) {
        approvedSubmit = null
        return
      }
      const form = draft()
      if (!form) return
      if (event.target === form) {
        queueMicrotask(() => {
          if (!event.defaultPrevented) approvedUnload = true
        })
        return
      }
      prevent(event)
      const target = event.target as HTMLFormElement,
        submitter = event.submitter
      ask(form, () => {
        if (!target.isConnected || typeof target.requestSubmit !== 'function') {
          approvedUnload = false
          return
        }
        approvedSubmit = target
        target.requestSubmit(submitter)
        approvedSubmit = null
        // A refused native constraint validation must keep unload protection.
        if (!target.checkValidity()) approvedUnload = false
      })
    },
    { capture: true, signal: lifetime },
  )
  document.addEventListener(
    'ket:popstate',
    (event) => {
      if (event.defaultPrevented) return
      const form = draft(),
        baseline = form && baselines.get(form)
      if (!form || !baseline) return
      const target = location.href
      prevent(event)
      // Keep the mounted draft at its committed location while the asynchronous question is open.
      history.pushState(baseline.state, '', baseline.url)
      ask(form, () => navigate(target, true))
    },
    { signal: lifetime },
  )
  window.addEventListener(
    'beforeunload',
    (event) => {
      if (!approvedUnload && draft()) {
        event.preventDefault()
        event.returnValue = ''
      }
    },
    { signal: lifetime },
  )
  document.addEventListener(
    'ket:navigation-complete',
    () => {
      approvedUnload = false
      capture()
      for (const form of forms()) {
        const baseline = baselines.get(form)
        if (baseline) {
          baseline.url = location.href
          baseline.state = history.state
        }
      }
    },
    { signal: lifetime },
  )
  document.addEventListener(
    'ket:navigation-error',
    () => {
      approvedUnload = false
      capture()
    },
    { signal: lifetime },
  )
  return () => observer.disconnect()
}
