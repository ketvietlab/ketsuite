import { CardGrid, ContentCard, Inline, LinkButton, ListChrome, Stack, Text, Thumbnail } from 'faifo-design'
import type { JSXChild } from '@ketvietlab/ketjs-view'
import { format } from './format.ts'
import type { Wording } from './present.ts'
import { statusBadge } from './row-parts.tsx'
import { imageOf } from './thumbnail.tsx'
import type { ProductListGroup, ProductListProps, ProductListRow } from './types.ts'

/** What the card view needs from the store. */
export type CardState = {
  props: ProductListProps
  wording: Wording
  recordHref: (row: ProductListRow) => string
  currentRow: string | undefined
}

const card = (state: CardState, row: ProductListRow) => {
  const { labels, price, quantity } = state.wording
  return ContentCard({
    title: row.name,
    href: state.recordHref(row),
    selected: state.currentRow === row.id,
    media: Thumbnail({ src: imageOf(state.props, row), alt: '' }),
    mediaPlacement: 'start',
    summary: [row.code, row.category, row.unit].filter(Boolean).join(' · ') || null,
    ...(row.available !== null
      ? {
          body: Text({
            children: format(labels['card.available'], { count: quantity(row.available) }),
            variant: 'bodySm',
            numeric: true,
          }),
        }
      : {}),
    meta: Inline({
      align: 'between',
      blockAlign: 'center',
      items: [
        Text({ children: price(row), variant: 'headingLg', numeric: true }),
        statusBadge(state.wording, row),
      ],
    }),
  })
}

export const productCards = (state: CardState, rows: readonly ProductListRow[]) =>
  CardGrid({ items: rows, id: (row) => row.id, card: (row) => card(state, row), minimum: 'wide' })

/** Cards under their groups: each group opens and closes by its link, and pages on its own. */
export const productCardGroups = (state: CardState, groups: readonly ProductListGroup[]): JSXChild => {
  const { labels, groupName } = state.wording
  return Stack({
    items: groups.map((group) =>
      Stack({
        gap: 'compact',
        items: [
          LinkButton({
            label: `${format(labels[group.open ? 'group.close' : 'group.open'], { group: groupName(group) })} (${group.count})`,
            href: group.href,
            variant: 'tertiary',
          }),
          ...(group.open && group.groups ? [productCardGroups(state, group.groups)] : []),
          ...(group.open && group.rows ? [productCards(state, group.rows)] : []),
          ...(group.open && group.pager
            ? [
                ListChrome({
                  pager: {
                    label: labels.pages,
                    summary: format(labels.range, {
                      from: group.pager.from,
                      to: group.pager.to,
                      total: group.pager.total,
                    }),
                    previousHref: group.pager.previous,
                    nextHref: group.pager.next,
                    previousLabel: labels.previous,
                    nextLabel: labels.next,
                  },
                }),
              ]
            : []),
        ],
      }),
    ),
  })
}
