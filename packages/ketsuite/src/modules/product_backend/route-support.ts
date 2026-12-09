import { text, type Route, type ServeContext } from '@ketvietlab/ketjs'

export type MediaRow = {
  id: string
  attachmentId: string
  templateId?: string | null
  productId?: string | null
  alt?: string | null
  primary: boolean
  attachment?: { name?: string; mimetype?: string }
}
export const crossSite = (req: Parameters<Route>[1]): boolean => {
  const origin = req.headers.origin as string | undefined
  if (!origin) return false
  try {
    return new URL(origin).host !== String(req.headers.host ?? '')
  } catch {
    return true
  }
}

/**
 * The two things every mutating route here has to establish before it reads a form.
 *
 * The admin authenticates with a session cookie, so a POST that arrives from
 * another origin carries the signed-in user's credentials without their intent —
 * which is why every write in this module refuses one, the same way user_backend,
 * company_backend and oauth_backend do.
 */
export const refusePost = (req: Parameters<Route>[1], accepts = 'POST') =>
  req.method !== 'POST'
    ? text(accepts, { status: 405 })
    : crossSite(req)
      ? text('Forbidden', { status: 403 })
      : null

export const invalidErrors = (url: URL, _: ReturnType<ServeContext['translate']>) =>
  url.searchParams.has('invalid') ? [_('product_backend.error.invalid')] : undefined
