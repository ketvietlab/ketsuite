import type { Translator } from '@ketvietlab/ketjs'
import type { ScreenProps } from '../../../../ui/client/screen-island.tsx'

/**
 * What a report island is given on the server: where it reads (with this page's company, branch and
 * language), which address it reads for, and what to say before there is an answer. The key changes
 * with the address, so a new period or grouping mounts a fresh island that reads again.
 */
export function screenProps(_: Translator, url: URL, name: string, readPath: string): ScreenProps {
  const source = new URL(readPath, url)
  for (const key of ['company', 'branch', 'lang'])
    if (url.searchParams.has(key)) source.searchParams.set(key, url.searchParams.get(key)!)
  const href = `${url.pathname}${url.search}`
  return {
    key: `${name}:${href}`,
    lang: _.locale === 'en' ? 'en' : 'vi',
    source: `${source.pathname}${source.search}`,
    href,
    labels: {
      loading: _('backend.relation.loading'),
      loadError: _('backend.collection.failed'),
      offline: _('backend.collection.offline'),
      denied: _('backend.collection.deniedTitle'),
      retry: _('backend.collection.retry'),
    },
  }
}
