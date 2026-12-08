/** Disposable preview enhancement. The original input remains the native multipart payload. */
export function installNativeImageFields(document: Document, signal: AbortSignal): () => void {
  const previews = new Map<HTMLElement, string>()
  const clear = (field: HTMLElement) => {
    const url = previews.get(field)
    if (url) URL.revokeObjectURL(url)
    previews.delete(field)
  }
  const refresh = (input: HTMLInputElement) => {
    const field = input.closest<HTMLElement>('[data-native-image-field]')
    if (!field) return
    input.setCustomValidity('')
    clear(field)
    const file = input.files?.[0]
    const preview = field.querySelector<HTMLImageElement>('[data-native-image-preview]')
    const empty = field.querySelector<HTMLElement>('[data-native-image-empty]')
    const supported = !!file && ['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
    if (preview) {
      preview.hidden = !supported
      if (supported) {
        const url = URL.createObjectURL(file)
        previews.set(field, url)
        preview.src = url
      } else preview.removeAttribute('src')
    }
    if (empty) empty.hidden = supported
  }
  document.addEventListener(
    'change',
    (event) => {
      if (event.target instanceof HTMLInputElement && event.target.type === 'file') refresh(event.target)
    },
    { signal },
  )
  for (const type of ['dragover', 'dragleave', 'drop'] as const)
    document.addEventListener(
      type,
      (event) => {
        const field =
          event.target instanceof Element
            ? event.target.closest<HTMLElement>('[data-native-image-field]')
            : null
        const input = field?.querySelector<HTMLInputElement>('input[type="file"]')
        if (!field || !input || input.disabled || !event.dataTransfer?.types.includes('Files')) return
        event.preventDefault()
        const zone = field.querySelector<HTMLElement>('[data-ui="image-drop-zone"]')
        if (zone) zone.dataset.drag = String(type === 'dragover')
        if (type !== 'drop' || !event.dataTransfer.files.length) return
        // A single image is one command. Multiple dropped files never disappear silently.
        if (event.dataTransfer.files.length !== 1) {
          input.setCustomValidity(input.dataset.fileCountMessage ?? '')
          input.reportValidity()
          return
        }
        input.files = event.dataTransfer.files
        input.dispatchEvent(new Event('change', { bubbles: true }))
      },
      { signal },
    )
  const observer = new MutationObserver(() => {
    for (const field of previews.keys()) if (!field.isConnected) clear(field)
  })
  observer.observe(document.body, { childList: true, subtree: true })
  const cleanup = () => {
    observer.disconnect()
    for (const field of previews.keys()) clear(field)
  }
  signal.addEventListener('abort', cleanup, { once: true })
  return cleanup
}
