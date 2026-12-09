// The Variants list's filters: the search, the status facets and the choice menus. Pure views
// of the store's query and answer; the island in ./list.tsx owns the listeners.

import type { JSXChild } from '@ketvietlab/ketjs-view'
import { LinkButton, ListChrome, Menu } from 'faifo-design'
import { savedFilterMenu } from '../list/filters/menu.tsx'
import { formatNumber } from '../../../../ui/number-format.ts'
import { VARIANT_EXPORT_PATH, VARIANT_LIST_PATH } from './paths.ts'
import { VARIANT_QUERY_KEYS, variantHref, variantQueryHref } from './query.ts'
import type { VariantAnswer, VariantListLabels, VariantListQuery } from './types.ts'

type Context = {
  base: string
  lang: 'vi' | 'en'
  labels: VariantListLabels
  query: VariantListQuery
  /** The answer whose figures are current; null while a failure leaves them unknown. */
  answer: VariantAnswer | null
}

const exportAction = ({ base, query, labels }: Context): JSXChild => {
  if (!labels.exportCsv) return null
  const target = new URL(variantQueryHref(base, { ...query, page: 1 }), 'https://variants.invalid')
  target.pathname = VARIANT_EXPORT_PATH
  return LinkButton({
    label: labels.exportCsv,
    href: `${target.pathname}${target.search}`,
    variant: 'secondary',
  })
}

const facet = (c: Context, status: 'active' | 'archived' | 'all', count?: number) => ({
  id: status,
  label: c.labels[status],
  href: variantQueryHref(c.base, { ...c.query, status, page: 1 }),
  active: c.query.status === status,
  ...(count === undefined ? {} : { count }),
})

// A choice, not a toggle: each menu's trigger names the value in force.
const typeMenu = (c: Context): JSXChild => {
  const { labels, query, answer } = c
  const name = (type: 'all' | 'goods' | 'service' | 'combo') =>
    type === 'goods'
      ? labels.goods
      : type === 'service'
        ? labels.service
        : type === 'combo'
          ? (labels.combo ?? 'Combo')
          : labels.typeAll
  return Menu({
    id: 'product-variants-type',
    label: `${labels.type}: ${name(query.type)}`,
    size: 'compact',
    selectionMode: 'single',
    count: query.type === 'all' ? 0 : 1,
    items: (['all', 'goods', 'service', 'combo'] as const).map((type) => ({
      id: type,
      label:
        type === 'all' || !answer
          ? name(type)
          : `${name(type)} (${formatNumber(c.lang, answer.counts[type] ?? 0, 3)})`,
      href: variantQueryHref(c.base, { ...query, type, page: 1 }),
      checked: type === query.type,
    })),
  })
}

const useMenu = (c: Context): JSXChild => {
  const { labels, query } = c
  const current = query.use ?? 'all'
  const names: Record<string, string> = {
    all: labels.useAll ?? labels.all,
    sale: labels.useSale ?? 'Can be sold',
    purchase: labels.usePurchase ?? 'Can be purchased',
    notSold: labels.useNotSold ?? 'Not sold',
    tracked: labels.useTracked ?? 'Tracked by lot',
  }
  return Menu({
    id: 'product-variants-use',
    label: `${labels.use ?? 'Use'}: ${names[current] ?? names.all}`,
    size: 'compact',
    selectionMode: 'single',
    items: Object.entries(names).map(([id, label]) => ({
      id,
      label,
      href: variantQueryHref(c.base, { ...query, use: id as VariantListQuery['use'], page: 1 }),
      checked: current === id,
    })),
  })
}

/** A menu over a list of named choices the answer carries (categories, tags). */
const namedMenu = (
  c: Context,
  options: {
    id: string
    label: string
    all: string
    current: string | null
    choices: Array<{ id: string; name: string }>
    pick: (id: string | null) => Partial<VariantListQuery>
  },
): JSXChild => {
  const current = options.current ?? ''
  if (!options.choices.length && !current) return null
  const chosen = options.choices.find((choice) => choice.id === current)
  const href = (id: string | null) => variantQueryHref(c.base, { ...c.query, ...options.pick(id), page: 1 })
  return Menu({
    id: options.id,
    label: `${options.label}: ${chosen?.name ?? options.all}`,
    size: 'compact',
    selectionMode: 'single',
    count: current ? 1 : 0,
    items: [
      { id: 'all', label: options.all, href: href(null), checked: !current },
      ...options.choices.map((choice) => ({
        id: choice.id,
        label: choice.name,
        href: href(choice.id),
        checked: choice.id === current,
      })),
    ],
  })
}

export const variantControls = (c: Context): JSXChild => {
  const { labels, query, answer } = c
  const hidden: Record<string, string> = {}
  const current = new URL(variantQueryHref(c.base, query), 'https://variants.invalid')
  for (const key of [...VARIANT_QUERY_KEYS, 'lang', 'company', 'branch'])
    if (key !== 'q' && current.searchParams.get(key)) hidden[key] = current.searchParams.get(key)!
  return ListChrome({
    actions: exportAction(c),
    search: {
      id: 'product-variants-search',
      action: VARIANT_LIST_PATH,
      name: 'q',
      value: query.q,
      label: labels.search,
      placeholder: labels.searchPlaceholder,
      submitLabel: labels.searchSubmit,
      hidden,
    },
    filtersLabel: labels.status,
    filterMenus: [
      typeMenu(c),
      namedMenu(c, {
        id: 'product-variants-category',
        label: labels.category,
        all: labels.categoryAll,
        current: query.categoryId,
        choices: answer?.categories ?? [],
        pick: (id) => ({ categoryId: id }),
      }),
      namedMenu(c, {
        id: 'product-variants-tag',
        label: labels.tag,
        all: labels.tagAll,
        current: query.tagId ?? null,
        choices: answer?.tags ?? [],
        pick: (id) => ({ tagId: id }),
      }),
      useMenu(c),
      savedFilterMenu(variantQueryHref(c.base, query), answer?.favorites ?? [], c.lang),
    ],
    facets: [
      facet(c, 'active', answer?.counts.active),
      facet(c, 'archived', answer?.counts.archived),
      facet(c, 'all', answer ? answer.counts.active + answer.counts.archived : undefined),
    ],
  })
}

export const variantPager = (c: Context, answer: VariantAnswer): JSXChild => {
  const go = (page: number) => variantQueryHref(c.base, { ...c.query, page })
  return ListChrome({
    pager: {
      label: c.labels.pager,
      summary: `${answer.page} / ${answer.pages}`,
      previousHref: answer.page > 1 ? go(answer.page - 1) : null,
      nextHref: answer.page < answer.pages ? go(answer.page + 1) : null,
      previousLabel: c.labels.previousPage!,
      nextLabel: c.labels.nextPage!,
    },
  })
}

export { variantHref }
