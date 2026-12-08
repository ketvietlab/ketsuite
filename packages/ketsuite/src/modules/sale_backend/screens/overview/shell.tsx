import type { Translator } from '@ketvietlab/ketjs'
import { html, renderIsland, trustedMarkup } from '@ketvietlab/ketjs-view'
import { WorkspacePage, linkButton, shell } from '../../../../ui/index.ts'
import type { Frame } from '../../../../ui/index.ts'
import { HELP } from '../../../product_backend/screens/help-words.ts'
import { OverviewHelp } from './help.tsx'
import { overviewIsland } from './view.tsx'
import { OVERVIEW_ISLAND, OVERVIEW_READ_PATH } from './paths.ts'
import type { OverviewProps } from './types.ts'

/**
 * The server document of the overview: the frame, the title, the create action and the guide. The
 * figures are not here: the island reads them for this address.
 */
export function overviewShell(_: Translator, frame: Frame, url: URL, createHref: string | null) {
  const lang = _.locale === 'en' ? 'en' : 'vi'
  const source = new URL(OVERVIEW_READ_PATH, url)
  for (const key of ['company', 'branch', 'lang'])
    if (url.searchParams.has(key)) source.searchParams.set(key, url.searchParams.get(key)!)
  const props: OverviewProps = {
    key: `overview:${url.pathname}${url.search}`,
    lang,
    source: `${source.pathname}${source.search}`,
    href: `${url.pathname}${url.search}`,
    labels: {
      loading: _('backend.relation.loading'),
      loadError: _('backend.collection.failed'),
      offline: _('backend.collection.offline'),
      denied: _('backend.collection.deniedTitle'),
      retry: _('backend.collection.retry'),
    },
  }
  const body = html`${trustedMarkup(renderIsland(OVERVIEW_ISLAND, overviewIsland, props, { tag: 'div', key: ['key'] }))}`
  return shell(
    _,
    _('sale_backend.dashboard.title'),
    <>
      <WorkspacePage
        variant="operational"
        frame={frame}
        title={_('sale_backend.dashboard.title')}
        actions={
          createHref
            ? linkButton({ label: _('sale_backend.action.create'), href: createHref, variant: 'primary' })
            : undefined
        }
        body={body}
      />
      <OverviewHelp lang={lang} />
    </>,
    {
      ...frame,
      topbar: false,
      ...(frame.applications
        ? { applications: { ...frame.applications, helpLabel: HELP[lang].trigger } }
        : {}),
    },
  )
}
