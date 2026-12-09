import { Button, EmptyState, LinkButton, Notice } from 'faifo-design'
import { format } from './format.ts'
import { PRODUCT_LIST_PATH, RETRY_ID } from './paths.ts'
import type { Wording } from './present.ts'
import type { ListPhase, ProductListAnswer, ProductListProps } from './types.ts'

/** Nothing recorded yet, or nothing matching: the first offers the create action, the second clears the query. */
export const emptyList = (props: ProductListProps, wording: Wording, answer: ProductListAnswer) => {
  const { labels, lang } = wording
  const clear = new URL(PRODUCT_LIST_PATH, 'http://ket.local')
  if (lang === 'en') clear.searchParams.set('lang', 'en')
  // An explicit empty query: clearing must not bring a default saved search back.
  clear.searchParams.set('q', '')
  return EmptyState({
    visual: answer.isEmpty ? 'start' : 'search',
    title: labels[answer.isEmpty ? 'empty.title' : 'filtered.title'],
    message: answer.isEmpty
      ? labels['empty.message']
      : answer.query.q
        ? format(labels['filtered.query'], { q: answer.query.q })
        : labels['filtered.message'],
    actions: answer.isEmpty
      ? props.createHref
        ? LinkButton({ label: labels.create, href: props.createHref, variant: 'primary' })
        : undefined
      : LinkButton({ label: labels['filtered.clear'], href: `${clear.pathname}${clear.search}` }),
  })
}

/** The range of rows the answer shows. */
export const rangeOf = (answer: ProductListAnswer) => {
  const from = answer.total ? (answer.page - 1) * answer.pageSize + 1 : 0
  const to = answer.groups ? answer.total : Math.min(answer.page * answer.pageSize, answer.total)
  return { from, to, total: answer.total }
}

/** A failed or offline read, with its retry; a refused read says so in the list's place instead. */
export const failureNotice = (wording: Wording, phase: ListPhase) => {
  if (phase === 'ready' || phase === 'loading' || phase === 'denied') return null
  return Notice({
    tone: phase === 'failed' ? 'danger' : 'warning',
    title: wording.labels[`${phase}.title`],
    message: wording.labels.retryHint,
    actions: Button({ label: wording.labels.retry, type: 'button', id: RETRY_ID }),
  })
}

export const announcement = (wording: Wording, shown: ReturnType<typeof rangeOf> | null): string =>
  shown ? (shown.total ? format(wording.labels.announce, shown) : wording.labels.announceNone) : ''
