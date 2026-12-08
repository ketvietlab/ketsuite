import type { Translator } from '@ketvietlab/ketjs'
import { html, renderIsland, trustedMarkup } from '@ketvietlab/ketjs-view'
import { ListPage, shell } from '../../../../ui/index.ts'
import type { Frame } from '../../../../ui/index.ts'
import { recordModalCreateHref } from '../../../../ui/record-islands.tsx'
import { HELP } from '../help-words.ts'
import { UnitHelp } from './help.tsx'
import { unitControls, unitFooter, unitResults } from './list.tsx'
import { UNIT_KIND, UNIT_READ_FN } from './paths.ts'
import { unitQuery } from './query.ts'
import type { UnitProps } from './types.ts'

const labels = (_: Translator): UnitProps['labels'] => ({
  ...Object.fromEntries(
    [
      'title',
      'search',
      'searchPlaceholder',
      'searchSubmit',
      'status',
      'active',
      'archived',
      'all',
      'kind',
      'kindAll',
      'kindReference',
      'kindDerived',
      'name',
      'conversion',
      'root',
      'products',
      'packagings',
      'state',
      'reference',
      'locked',
      'pager',
      'retryHint',
      'offline',
      'loadError',
      'deniedTitle',
      'deniedMessage',
      'announce',
      'announceNone',
    ].map((key) => [key, _(`product_backend.uom.${key}`)]),
  ),
  region: _('product_backend.uom.title'),
  empty: _('product_backend.uom.empty'),
  emptyHint: _('product_backend.uom.emptyHint'),
  noMatches: _('product_backend.uom.noMatch'),
  noMatchesHint: _('product_backend.uom.noMatchHint'),
  selectAll: _('backend.table.selectAll'),
  selectRow: _('backend.table.selectRow'),
  sortedAscending: _('product_backend.table.sortAscending'),
  sortedDescending: _('product_backend.table.sortDescending'),
  previousPage: _('backend.chrome.previous'),
  nextPage: _('backend.chrome.next'),
  loading: _('backend.relation.loading'),
  loadError: _('product_backend.uom.loadError'),
  retry: _('backend.relation.retry'),
})

export function unitsScreen(_: Translator, frame: Frame, url: URL, create: boolean) {
  const lang = _.locale === 'en' ? 'en' : 'vi'
  const query = unitQuery(url)
  const source = new URL(`/_ket/fn/${UNIT_READ_FN}`, url)
  for (const key of ['company', 'branch', 'lang'])
    if (url.searchParams.has(key)) source.searchParams.set(key, url.searchParams.get(key)!)
  const props: UnitProps = {
    key: `unit:${query.href}`,
    lang,
    query,
    source: `${source.pathname}${source.search}`,
    labels: labels(_),
  }
  const part = (name: string, controller: typeof unitControls) =>
    html`${trustedMarkup(renderIsland(`product.uom-${name}`, controller, props, { tag: 'div', key: ['key'] }))}`
  const parts = {
    controls: part('controls', unitControls),
    body: part('results', unitResults),
    footer: part('footer', unitFooter),
  }
  frame = {
    ...frame,
    chrome: create
      ? {
          create: {
            label: _('product_backend.uom.create'),
            path: recordModalCreateHref(url, { kind: UNIT_KIND }),
          },
        }
      : {},
  }
  return shell(
    _,
    _('product_backend.uom.title'),
    <>
      <ListPage
        variant="operational"
        frame={frame}
        context={null}
        title={_('product_backend.uom.title')}
        controls={parts.controls}
        body={parts.body}
        footer={parts.footer}
      />
      <UnitHelp lang={lang} />
    </>,
    {
      ...frame,
      chrome: null,
      topbar: false,
      ...(frame.applications
        ? { applications: { ...frame.applications, helpLabel: HELP[lang].trigger } }
        : {}),
    },
  )
}
