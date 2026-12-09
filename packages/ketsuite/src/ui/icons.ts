import { trustedMarkup, type Markup } from '@ketvietlab/ketjs-view'

import { portoFaifoSymbols } from './porto-faifo.generated.ts'

// Porto Faifo does not have equivalent handshake and fingerprint symbols.
// Retain the existing Lucide glyphs (ISC, © Lucide Contributors).
const legacyPaths: Readonly<Record<string, string>> = {
  handshake:
    '<path d="m11 17 2 2a1 1 0 1 0 3-3" /> <path d="m14 14 2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4" /> <path d="m21 3 1 11h-2" /> <path d="M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3" /> <path d="M3 4h8" />',
  fingerprint:
    '<path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4" /> <path d="M14 13.12c0 2.38 0 6.38-1 8.88" /> <path d="M17.29 21.02c.12-.6.43-2.3.5-3.02" /> <path d="M2 12a10 10 0 0 1 18-6" /> <path d="M2 16h.01" /> <path d="M21.8 16c.2-2 .131-5.354 0-6" /> <path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2" /> <path d="M8.65 22c.21-.66.45-1.32.57-2" /> <path d="M9 6.8a6 6 0 0 1 9 5.2v2" />',
}

const symbols: Readonly<Record<string, { readonly 20: string }>> = portoFaifoSymbols

/** The data-ui names this file emits. See ui/hooks.ts. */
export const HOOKS = ['icon'] as const

export const hasIcon = (name: string): boolean =>
  Object.hasOwn(symbols, name) || Object.hasOwn(legacyPaths, name)

/** Return decoration for a known glyph, or empty markup for an unknown name. */
export const icon = (name: string | null | undefined): Markup => {
  if (!name) return trustedMarkup('')

  const start = '<svg xmlns="http://www.w3.org/2000/svg" data-ui="icon" aria-hidden="true"'
  if (Object.hasOwn(symbols, name)) {
    return trustedMarkup(`${start} viewBox="0 0 20 20" fill="currentColor">${symbols[name]![20]}</svg>`)
  }
  if (Object.hasOwn(legacyPaths, name)) {
    return trustedMarkup(
      `${start} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ` +
        `stroke-linecap="round" stroke-linejoin="round">${legacyPaths[name]}</svg>`,
    )
  }
  return trustedMarkup('')
}
