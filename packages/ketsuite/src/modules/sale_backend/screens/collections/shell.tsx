import type { Translator } from '@ketvietlab/ketjs'
import { Inline, LinkButton } from 'faifo-design'
import { html, renderIsland, trustedMarkup } from '@ketvietlab/ketjs-view'
import { WorkspacePage, shell } from '../../../../ui/index.ts'
import type { Frame } from '../../../../ui/index.ts'
import { HELP } from '../../../product_backend/screens/help-words.ts'
import type { CollectionAction } from './forms.ts'
import { CollectionsHelp } from './help.tsx'
import { actionHref } from './links.ts'
import { COLLECTION_ISLAND, COLLECTION_READ_PATH } from './paths.ts'
import { collectionsIsland } from './view.tsx'
import type { CollectionLinks, CollectionsProps } from './types.ts'

const HEADER: CollectionAction[] = ['collect', 'qr', 'handin', 'match']

/**
 * The server document of the workspace: the frame, the title, the header actions the reader may use
 * and the guide. The queues are not here: the island reads them for this address.
 */
export function collectionsShell(
  _: Translator,
  frame: Frame,
  url: URL,
  links: Pick<CollectionLinks, 'lang' | 'inherited'>,
  permissions: Record<CollectionAction, boolean>,
) {
  const lang = _.locale === 'en' ? 'en' : 'vi'
  const source = new URL(COLLECTION_READ_PATH, url)
  for (const key of ['company', 'branch', 'lang'])
    if (url.searchParams.has(key)) source.searchParams.set(key, url.searchParams.get(key)!)
  const props: CollectionsProps = {
    key: `collections:${url.pathname}${url.search}`,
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
  const body = html`${trustedMarkup(renderIsland(COLLECTION_ISLAND, collectionsIsland, props, { tag: 'div', key: ['key'] }))}`
  const actions = HEADER.filter((action) => permissions[action]).map((action) => (
    <LinkButton
      href={actionHref(links, action)}
      variant="tertiary"
      label={_(`sale_backend.collection.${action}`)}
    />
  ))
  return shell(
    _,
    _('sale_backend.collection.title'),
    <>
      <WorkspacePage
        variant="operational"
        frame={frame}
        title={_('sale_backend.collection.title')}
        actions={actions.length ? <Inline items={actions} /> : undefined}
        body={body}
      />
      <CollectionsHelp lang={lang} />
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
