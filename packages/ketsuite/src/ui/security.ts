import type { SecurityHeaders } from '@ketvietlab/ketjs'

/**
 * The response headers every deployment serving the backend shell declares.
 *
 * The shared `faifo-design` stylesheet embeds its Porto Faifo WOFF2 files as `data:`
 * URIs in `@font-face`. KetJS's default policy names no `font-src`, so `default-src 'self'`
 * blocked every face and pages fell back to the next font in the stack. This adds only
 * the narrowest source that admits them; every other directive keeps the KetJS default.
 */
export const backendSecurityHeaders = {
  contentSecurityPolicy: { 'font-src': "'self' data:" },
} as const satisfies SecurityHeaders
