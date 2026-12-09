import { recordModalHref } from '../../../../../ui/record-islands.tsx'
import { softNavigate } from '../../../../../ui/client/soft-navigate.ts'
import { BULK_FORM } from '../paths.ts'
import type { BulkProps, ListPhase } from '../types.ts'
import { BULK_EDIT_LIMIT } from './bar.tsx'
import type { BulkAction } from './confirm.ts'

/**
 * The toolbar's submit: edit opens the bulk-edit modal over the list with the selection in its
 * address; archive and delete ask first. The dialog's own confirm button posts the selection.
 */
export const onBulkSubmit = (
  event: Event,
  state: {
    bulk: BulkProps | null | undefined
    href: string
    ids: string[]
    phase: ListPhase
    ask: (action: BulkAction, from: HTMLElement | null) => void
  },
) => {
  const form = event.target as HTMLFormElement
  if (form.id !== BULK_FORM) return
  const submitter = (event as SubmitEvent).submitter as HTMLButtonElement | null
  if (submitter?.closest('[data-ui="dialog"]')) return
  event.preventDefault()
  if (
    submitter?.value === 'edit' &&
    state.bulk?.edit &&
    state.ids.length &&
    state.ids.length <= BULK_EDIT_LIMIT &&
    state.phase === 'ready'
  ) {
    const target = new URL(state.href, location.href)
    target.searchParams.delete('bulkProduct')
    for (const id of state.ids) target.searchParams.append('bulkProduct', id)
    softNavigate(recordModalHref(target, { kind: 'product.bulkEdit', id: 'new' }))
    return
  }
  const action: BulkAction | null =
    submitter?.value === 'delete' ? 'delete' : submitter?.value === 'archive' ? 'archive' : null
  if (action && state.ids.length && state.phase === 'ready') state.ask(action, submitter)
}
