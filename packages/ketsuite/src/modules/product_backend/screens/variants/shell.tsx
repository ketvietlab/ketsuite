import type { Translator } from '@ketvietlab/ketjs'
import { html, renderIsland, trustedMarkup } from '@ketvietlab/ketjs-view'
import { ListPage, shell } from '../../../../ui/index.ts'
import type { Frame } from '../../../../ui/index.ts'
import { HELP } from '../help-words.ts'
import { VariantsHelp } from './help.tsx'
import { variantControlsView, variantFooterView, variantResultsView } from './list.tsx'
import { variantQuery } from './query.ts'
import { VARIANT_PAGE_SIZE } from './read.ts'
import type { VariantListLabels, VariantListProps } from './types.ts'

const WORDS = [
  'search',
  'searchPlaceholder',
  'searchSubmit',
  'status',
  'active',
  'archived',
  'all',
  'type',
  'typeAll',
  'goods',
  'service',
  'combo',
  'tag',
  'tagAll',
  'category',
  'categoryAll',
  'code',
  'name',
  'barcode',
  'price',
  'cost',
  'onHand',
  'available',
  'exportCsv',
  'use',
  'useAll',
  'useSale',
  'usePurchase',
  'useNotSold',
  'useTracked',
  'sortAsc',
  'sortDesc',
  'noMatch',
  'noMatchHint',
  'goTemplates',
  'pager',
  'clearFilters',
  'offline',
  'retryHint',
  'deniedTitle',
  'deniedMessage',
  'missingRow',
  'announce',
  'announceNone',
] as const

const listLabels = (_: Translator): VariantListLabels =>
  ({
    ...Object.fromEntries(WORDS.map((key) => [key, _(`product_backend.variantList.${key}`)])),
    region: _('product_backend.variantList.title'),
    selectAll: _('backend.table.selectAll'),
    selectRow: _('backend.table.selectRow'),
    sortedAscending: _('product_backend.table.sortAscending'),
    sortedDescending: _('product_backend.table.sortDescending'),
    previousPage: _('backend.chrome.previous'),
    nextPage: _('backend.chrome.next'),
    loading: _('backend.relation.loading'),
    loadError: _('product_backend.variantList.loadError'),
    retry: _('backend.relation.retry'),
    empty: _('product_backend.variantList.empty'),
    emptyHint: _('product_backend.variantList.emptyHint'),
  }) as VariantListLabels

/**
 * The Variants screen. `ListPage` owns the title; three islands sharing one store own the
 * query, the rows and the pager, and the server renders them loading only (./list.tsx). The
 * guide sits beside them in the content slot, opened from the rail's Help.
 */
export function variantsScreen(_: Translator, frame: Frame, url: URL, read: string) {
  const lang = _.locale === 'en' ? 'en' : 'vi'
  // The list's own address: what belongs to a record or a one-off message is not list state.
  const listUrl = new URL(url)
  for (const key of ['record', 'bulkProduct']) listUrl.searchParams.delete(key)
  const href = `${listUrl.pathname}${listUrl.search}`
  const props: VariantListProps = {
    key: `variants:${href}`,
    href,
    lang,
    query: variantQuery(new URL(href, url), VARIANT_PAGE_SIZE),
    read,
    labels: listLabels(_),
  }
  const part = (name: string, controller: typeof variantControlsView) =>
    html`${trustedMarkup(renderIsland(`product.variant-${name}`, controller, props, { tag: 'div', key: ['key'] }))}`
  return shell(
    _,
    _('product_backend.variantList.title'),
    <>
      <ListPage
        variant="operational"
        frame={frame}
        context={null}
        title={_('product_backend.variantList.title')}
        controls={part('controls', variantControlsView)}
        body={part('results', variantResultsView)}
        footer={part('footer', variantFooterView)}
      />
      <VariantsHelp lang={lang} />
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
