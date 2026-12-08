import { text, type Row, type Route, type ServeContext } from '@ketvietlab/ketjs'
import { adminPage, inLocale } from '../../../backend/screen.ts'
import { seeOther } from '../../../backend/forms.ts'
import { receiveAttachment } from '../../../storage/routes.ts'
import { COLLECTION_PATH } from './paths.ts'
import { proofPage } from './proof-page.tsx'

/** A POST must come from this site: the cross-site fetch metadata and the origin both say so. */
function fromThisSite(req: Parameters<Route>[1]): boolean {
  if (req.headers['sec-fetch-site'] === 'cross-site') return false
  try {
    return !req.headers.origin || new URL(String(req.headers.origin)).host === req.headers.host
  } catch {
    return false
  }
}

/** The proof page of one collection: GET draws the upload, POST stores the file and attaches it. */
export const collectionProofRoute =
  (ctx: ServeContext): Route =>
  async (url, req, params) => {
    if (!['GET', 'POST'].includes(req.method ?? 'GET')) return text('GET or POST', { status: 405 })
    for (const fn of ['sale.getCollection', 'sale.attachCollectionProof', 'storage.createAttachment'])
      if (!(await ctx.allows(fn, url, req))) return text('Forbidden', { status: 403 })
    const record = (await ctx.call('sale.getCollection', { id: params.id }, url, req)) as Row | null
    if (!record) return text('Not found', { status: 404 })
    let failed = false
    if (req.method === 'POST') {
      if (!fromThisSite(req)) return text('Forbidden', { status: 403 })
      try {
        const file = await receiveAttachment(ctx, url, req, {
          resModel: 'sale.Collection',
          resId: params.id,
          public: false,
          maxBytes: 5 * 1024 * 1024,
        })
        const result = (await ctx.call(
          'sale.attachCollectionProof',
          { id: params.id, attachmentId: file.id },
          url,
          req,
        )) as Row
        if (result.ok === true)
          return seeOther(
            inLocale(url, `${COLLECTION_PATH}?orderId=${encodeURIComponent(String(record.orderId))}`),
          )
        failed = true
      } catch {
        failed = true
      }
    }
    return adminPage(ctx, url, req, {
      title: 'sale_backend.collection.uploadProof',
      body: (_, frame) => proofPage(_, frame, url, failed),
    })
  }
