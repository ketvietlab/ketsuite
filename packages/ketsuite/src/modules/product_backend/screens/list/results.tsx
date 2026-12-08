import { EmptyState, Notice, Stack, Text } from 'faifo-design'
import type { IslandController } from '@ketvietlab/ketjs-view'
import { IslandRegion, PoliteStatus } from '../../../../ui/client/island-markup.tsx'
import { productCardGroups, productCards } from './cards.tsx'
import { viewOf } from './query.ts'
import { announcement, emptyList, failureNotice, rangeOf } from './states.tsx'
import type { ListStore } from './store.ts'
import { productTable } from './table.tsx'

/** The page's body: the rows or cards and what the list says about them. It reads the pages and follows history. */
export const listResults = (store: ListStore): IslandController => {
  const { props, wording } = store
  const { labels } = wording
  return {
    view: () => {
      const phase = store.phase()
      const answer = phase === 'denied' ? null : store.result()
      const view = viewOf(store.href())
      const shown = answer ? rangeOf(answer) : null
      const rowState = { props, wording, recordHref: store.recordHref, currentRow: store.currentRow() }
      const bulkError = store.bulkError()
      return (
        <IslandRegion marker="product-list" busy={phase === 'loading'}>
          {Stack({
            items: [
              ...(bulkError
                ? [
                    Notice({
                      tone: 'danger',
                      title: labels['bulkError.title'],
                      message: labels[bulkError === 'archive' ? 'bulkError.archive' : 'bulkError.delete'],
                    }),
                  ]
                : []),
              ...(store.missingRow()
                ? [Notice({ tone: 'info', title: labels['col.product'], message: labels.rowMissing })]
                : []),
              failureNotice(wording, phase),
              phase === 'denied'
                ? EmptyState({
                    visual: 'locked',
                    title: labels['denied.title'],
                    message: labels['denied.message'],
                  })
                : !answer && phase !== 'loading'
                  ? null
                  : answer && !answer.total
                    ? emptyList(props, wording, answer)
                    : view === 'kanban' && answer
                      ? answer.groups
                        ? productCardGroups(rowState, answer.groups)
                        : productCards(rowState, answer.rows)
                      : productTable(
                          {
                            ...rowState,
                            selection: store.selection(),
                            select: (ids, anchor) => store.selection.set({ ids, anchor }),
                            busy: store.dimmed(),
                          },
                          answer,
                        ),
            ].filter(Boolean),
          })}
          <PoliteStatus>
            {Text({ children: announcement(wording, shown), visuallyHidden: true })}
          </PoliteStatus>
        </IslandRegion>
      )
    },
    mount: (context) => store.start(context, store.onClick),
    dispose: () => store.stop(),
  }
}
