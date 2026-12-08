import { json, text } from '@ketvietlab/ketjs'
import type { RouteEntry } from '@ketvietlab/ketjs'
import { catalogueRecords } from '../records/config.ts'
import { loadCatalogueRecordContext } from './catalogue-record-context.ts'

export const hospitalityRecordContextRequest: RouteEntry = (ctx) => async (url, req) => {
  if (req.method !== 'GET') return text('GET', { status: 405 })
  const definition = catalogueRecords.find((item) =>
    url.pathname.startsWith(`/admin/hospitality/${item.path}/`),
  )
  if (!definition) return text('Not found', { status: 404 })
  const result = await loadCatalogueRecordContext(
    ctx,
    url,
    req,
    definition,
    decodeURIComponent(url.pathname.split('/').at(-2)!),
  )
  return 'envelope' in result ? json(result.envelope) : result
}
