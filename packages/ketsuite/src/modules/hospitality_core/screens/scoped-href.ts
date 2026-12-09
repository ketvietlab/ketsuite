/** Native GET forms must submit repeated execution values; action query strings are not retained. */
export function hospitalityExecutionFields(current: URL): Record<string, string | string[]> {
  return Object.fromEntries(
    ['company', 'companies', 'branch', 'branches', 'lang'].flatMap((key) => {
      const values = current.searchParams.getAll(key)
      return values.length ? [[key, values.length === 1 ? values[0]! : values]] : []
    }),
  )
}

/** Carry the selected tenant, branch and language through native links and post redirects. */
export function hospitalityScopedHref(current: URL, destination: string) {
  const next = new URL(destination, current)
  if (next.origin !== current.origin) return destination
  for (const key of ['company', 'companies', 'branch', 'branches', 'lang']) {
    if (next.searchParams.has(key)) continue
    for (const value of current.searchParams.getAll(key)) next.searchParams.append(key, value)
  }
  return next.pathname + next.search + next.hash
}

/** Native create links carry the collection's query; retain it through refusal and save. */
export function hospitalityCatalogueCreateBack(current: URL, collectionPath: string): string {
  const fallback = new URL(collectionPath, current)
  for (const key of [
    'q',
    'state',
    'sort',
    'direction',
    'page',
    'pageSize',
    'property',
    'roomType',
    'floor',
  ]) {
    const values = current.searchParams.getAll(key)
    if (values.length) fallback.searchParams.delete(key)
    for (const value of values) fallback.searchParams.append(key, value)
  }
  return hospitalityRecordBack(current.href, fallback.pathname + fallback.search)
}

/** Return only to a known Hospitality workspace or catalogue owner in the current scope. */
export function hospitalityRecordBack(currentHref: string | undefined, fallback: string): string {
  const current = new URL(currentHref ?? fallback, 'http://hospitality.local')
  const requested = current.searchParams.get('returnTo')
  let target = new URL(fallback, current)
  if (requested) {
    try {
      const candidate = new URL(requested, current)
      if (
        candidate.origin === current.origin &&
        [
          '/admin/hospitality/front-desk',
          '/admin/hospitality/tape-chart',
          '/admin/hospitality/reservations',
          '/admin/hospitality/stays',
          '/admin/hospitality/folios',
          '/admin/hospitality/billing',
          '/admin/hospitality/services',
          '/admin/hospitality/housekeeping/rooms',
          '/admin/hospitality/product-fulfillments',
          '/admin/hospitality/properties',
          '/admin/hospitality/rooms',
          '/admin/hospitality/room-types',
          '/admin/hospitality/rate-plans',
          '/admin/hospitality/amenities',
          '/admin/hospitality/policies',
          '/admin/hospitality/housekeeping',
        ].includes(candidate.pathname)
      )
        target = candidate
      else if (
        candidate.origin === current.origin &&
        /^\/admin\/hospitality\/(?:rooms|room-types|housekeeping\/rooms)\/[^/]+$/u.test(candidate.pathname)
      )
        target = candidate
    } catch {
      /* Malformed links fall back to the record's collection. */
    }
  }
  for (const key of ['company', 'companies', 'branch', 'branches', 'lang']) {
    target.searchParams.delete(key)
    for (const value of current.searchParams.getAll(key)) target.searchParams.append(key, value)
  }
  return target.pathname + target.search + target.hash
}
