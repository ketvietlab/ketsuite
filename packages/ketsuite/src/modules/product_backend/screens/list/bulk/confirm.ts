import { attachClientModalInteractions } from 'faifo-design'

export type BulkAction = 'archive' | 'delete'

/**
 * The dialog that asks before archiving or deleting the selected rows. It owns focus while it is
 * open and gives it back to the button that opened it.
 */
export const createBulkConfirm = (confirming: { set: (action: BulkAction | null) => void }) => {
  let releaseModal: (() => void) | undefined
  let opener: HTMLElement | null = null
  const release = () => {
    releaseModal?.()
    releaseModal = undefined
  }
  return {
    open(action: BulkAction, from: HTMLElement | null) {
      opener = from
      confirming.set(action)
      // The dialog is in the DOM after this render; it owns focus until it closes.
      queueMicrotask(() => {
        releaseModal?.()
        releaseModal = attachClientModalInteractions(document)
      })
    },
    close() {
      release()
      confirming.set(null)
      const back = opener
      opener = null
      if (back?.isConnected) back.focus()
    },
    release,
  }
}
