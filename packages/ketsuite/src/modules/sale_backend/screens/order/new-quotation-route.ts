import { text } from '@ketvietlab/ketjs'
import type { Route, ServeContext } from '@ketvietlab/ketjs'
import { seeOther } from '../../../backend/forms.ts'
import type { AnyRow } from '../../../backend/screen.ts'
import { createQuotation } from './create.ts'
import { crossSite } from './guard.ts'
import { quotationCreatePath, quotationListPath } from './href.ts'
import { orderPage } from './page-route.ts'

export const newQuotationRoute =
  (ctx: ServeContext): Route =>
  async (url, req) => {
    const listPath = quotationListPath(url)
    const createPath = quotationCreatePath(url)
    if (req.method === 'POST') {
      if (crossSite(req)) return text('Forbidden', { status: 403 })
      const result = await createQuotation(ctx, url, req)
      return (result as AnyRow).ok
        ? seeOther(listPath)
        : seeOther(`${createPath}${createPath.includes('?') ? '&' : '?'}invalid=1`)
    }
    if (req.method !== 'GET') return text('GET or POST', { status: 405 })
    return orderPage(ctx)(url, req, { id: 'new' })
  }
