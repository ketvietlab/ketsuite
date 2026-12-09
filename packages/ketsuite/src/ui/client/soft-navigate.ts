/** Fired on the document to ask the shell to go to an address of this site. */
export const NAVIGATE_EVENT = 'faifo:navigate'

export type NavigateDetail = { href: string }

/**
 * Goes to another address of this site the way a link click does: the shell swaps only the
 * slots that differ (frame, sidebar and scroll of the rest stay), and the address enters history.
 * The shell answers the event with its injected `navigation` (see `backendShell`); when nothing
 * answers (a document the shell does not own) the browser loads the page, as it always did.
 */
export const softNavigate = (target: string | URL): void => {
  const href = new URL(target, location.href).href
  const answered = !document.dispatchEvent(
    new CustomEvent<NavigateDetail>(NAVIGATE_EVENT, { detail: { href }, cancelable: true }),
  )
  if (answered) return
  location.assign(href)
}
