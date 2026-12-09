export const RECONCILIATION_PATH = '/admin/sales/payment-reconciliation'

export function queuePath(url: URL, options: { subpath?: string; offset?: number } = {}) {
  const query = new URLSearchParams(url.search)
  for (const key of [...query.keys()])
    if (!['company', 'branch', 'lang', 'method', 'from', 'to', 'offset'].includes(key)) query.delete(key)
  if (options.offset !== undefined) {
    query.delete('offset')
    if (options.offset) query.set('offset', String(options.offset))
  }
  return RECONCILIATION_PATH + (options.subpath ?? '') + (query.size ? '?' + query : '')
}

export function orderLink(url: URL, id: string) {
  const query = new URLSearchParams({ tab: 'payments' })
  for (const key of ['company', 'branch', 'lang']) {
    const value = url.searchParams.get(key)
    if (value) query.set(key, value)
  }
  return `/admin/sales/orders/${encodeURIComponent(id)}?${query}`
}
