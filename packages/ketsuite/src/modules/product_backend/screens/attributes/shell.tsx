import type { Translator } from '@ketvietlab/ketjs'
import { html, renderIsland, trustedMarkup } from '@ketvietlab/ketjs-view'
import { ListPage, shell } from '../../../../ui/index.ts'
import type { Frame } from '../../../../ui/index.ts'
import { AttributeHelp } from './help.tsx'
import { HELP } from '../help-words.ts'
import { recordModalCreateHref } from '../../../../ui/record-islands.tsx'
import { attributeControls, attributeResults, attributeFooter } from './list.tsx'
import { ATTRIBUTE_KIND, ATTRIBUTE_READ_FN } from './paths.ts'
import { ATTRIBUTE_FILTERS, attributeQuery } from './query.ts'
import type { AttributeProps } from './types.ts'
const labels = (_: Translator): AttributeProps['labels'] => {
  const words: Record<string, string> = {
    ...Object.fromEntries(
      [
        'title',
        'search',
        'searchSubmit',
        'filters',
        'archived',
        'values',
        'valueCount',
        'usageCount',
        'displayType',
        'createVariant',
        'noValues',
        'empty',
        'emptyHint',
        'noMatches',
        'noMatchesHint',
        'retry',
        'denied',
        'offline',
        'loadError',
      ].map((key) => [key, _(`product_backend.attributes.${key}`)]),
    ),
    ...Object.fromEntries(
      ATTRIBUTE_FILTERS.flatMap((group) =>
        group.values.map((value) => [`${group.key}.${value}`, _(`product_backend.${group.key}.${value}`)]),
      ),
    ),
    name: _('product_backend.field.name'),
    region: _('product_backend.attributes.title'),
    selectAll: _('backend.table.selectAll'),
    selectRow: _('backend.table.selectRow'),
    sortedAscending: _('product_backend.table.sortAscending'),
    sortedDescending: _('product_backend.table.sortDescending'),
    previousPage: _('backend.chrome.previous'),
    nextPage: _('backend.chrome.next'),
    loading: _('backend.relation.loading'),
  }
  return words as AttributeProps['labels']
}
export function attributesScreen(_: Translator, frame: Frame, url: URL, create: boolean) {
  const lang = _.locale === 'en' ? 'en' : 'vi'
  const query = attributeQuery(url)
  const source = new URL(`/_ket/fn/${ATTRIBUTE_READ_FN}`, url)
  for (const key of ['company', 'branch', 'lang'])
    if (url.searchParams.has(key)) source.searchParams.set(key, url.searchParams.get(key)!)
  const props: AttributeProps = {
    key: `attribute:${query.href}`,
    lang,
    query,
    source: `${source.pathname}${source.search}`,
    labels: labels(_),
  }
  const part = (name: string, controller: typeof attributeControls) =>
    html`${trustedMarkup(renderIsland(`product.attribute-${name}`, controller, props, { tag: 'div', key: ['key'] }))}`
  const parts = {
    controls: part('controls', attributeControls),
    body: part('results', attributeResults),
    footer: part('footer', attributeFooter),
  }
  frame = {
    ...frame,
    chrome: create
      ? {
          create: {
            label: _('product_backend.attributes.createTitle'),
            path: recordModalCreateHref(url, { kind: ATTRIBUTE_KIND }),
          },
        }
      : {},
  }
  return shell(
    _,
    _('product_backend.attributes.title'),
    <>
      <ListPage
        variant="operational"
        frame={frame}
        context={null}
        title={_('product_backend.attributes.title')}
        controls={parts.controls}
        body={parts.body}
        footer={parts.footer}
      />
      <AttributeHelp lang={lang} />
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
