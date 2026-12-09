import { ListChrome } from 'faifo-design'
import type { IslandController } from '@ketvietlab/ketjs-view'
import { IslandRegion } from '../../../../ui/client/island-markup.tsx'
import { format } from './format.ts'
import { rangeOf } from './states.tsx'
import type { ListStore } from './store.ts'

/** The page's footer: the pager, when the rows run to more than one page. */
export const listFooter = (store: ListStore): IslandController => {
  const { labels } = store.wording
  return {
    view: () => {
      const answer = store.phase() === 'denied' ? null : store.result()
      const shown = answer ? rangeOf(answer) : null
      return (
        <IslandRegion marker="product-list-footer">
          {answer && !answer.groups && answer.pages > 1 && shown
            ? ListChrome({
                pager: {
                  label: labels.pages,
                  summary: format(labels.range, shown),
                  previousHref: answer.previous,
                  nextHref: answer.next,
                  previousLabel: labels.previous,
                  nextLabel: labels.next,
                },
              })
            : null}
        </IslandRegion>
      )
    },
    mount: (context) => {
      ;(context.root as unknown as HTMLElement).addEventListener('click', store.onClick, {
        signal: context.lifetime,
      })
    },
  }
}
