import type { Translator } from '@ketvietlab/ketjs'

/** A sales state or status in the reader's language; the value survives as data. */
export const saleGroupLabel = (_: Translator, key: string, value: unknown): string => {
  const raw = value == null ? '' : String(value)
  if (!raw) return _('backend.chrome.groupEmpty')
  const message = `sale_backend.${key}.${raw}`
  return _.resolves(message) ? _(message) : raw
}
