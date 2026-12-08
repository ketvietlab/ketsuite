import { LinkButton, ListChrome, Menu } from 'faifo-design'
import type { IslandController } from '@ketvietlab/ketjs-view'
import { IslandRegion } from '../../../../ui/client/island-markup.tsx'
import { bulkBar, bulkConfirmDialog, bulkForm } from './bulk/bar.tsx'
import { onBulkSubmit } from './bulk/submit.ts'
import { savedFilterMenu } from './filters/menu.tsx'
import { exportHref, viewOf, withView } from './query.ts'
import type { ListStore } from './store.ts'

/** The tag menu: every tag the list is told about, the active one in the label. */
const tagMenu = (store: ListStore) => {
  const { labels } = store.wording
  const tags = store.result()?.tags
  return tags?.length
    ? Menu({
        id: 'product-template-tags',
        label: `${labels.tags}: ${tags.find((tag) => tag.active)?.name || labels.allTags}`,
        size: 'compact',
        selectionMode: 'single',
        items: tags.map((tag) => ({
          id: tag.id || 'all',
          label: tag.name || labels.allTags,
          href: tag.href,
          checked: tag.active,
        })),
      })
    : null
}

/**
 * The page's controls slot: search, filters, views and, with rows selected, the bulk bar
 * with the form it posts and the dialog that asks first.
 */
export const listControls = (store: ListStore): IslandController => {
  const { props, wording } = store
  const { labels } = wording
  const onSubmit = (event: Event) =>
    onBulkSubmit(event, {
      bulk: props.bulk,
      href: store.href(),
      ids: store.selection().ids,
      phase: store.phase(),
      ask: store.confirm.open,
    })
  return {
    view: () => {
      const view = viewOf(store.href())
      const selected = store.selection().ids.length
      const action = store.confirming()
      return (
        <IslandRegion marker="product-list-controls">
          {props.bulk && !action ? bulkForm(props.bulk, store.href()) : null}
          {ListChrome({
            query: store.search.view(),
            actions: LinkButton({
              label: labels.exportCsv,
              href: exportHref(store.href()),
              variant: 'secondary',
            }),
            filterMenus: [
              savedFilterMenu(store.href(), store.result()?.favorites ?? [], props.lang),
              tagMenu(store),
            ],
            viewsLabel: labels['view.label'],
            views: (['list', 'kanban'] as const).map((id) => ({
              id,
              label: labels[`view.${id}`],
              href: withView(store.href(), id),
              active: view === id,
            })),
            ...(props.bulk && view === 'list' ? bulkBar(props.bulk, wording, selected, store.phase()) : {}),
          })}
          {action
            ? bulkConfirmDialog(props.bulk, wording, action, store.selection().ids, store.href())
            : null}
        </IslandRegion>
      )
    },
    mount: (context) => {
      const element = context.root as unknown as HTMLElement
      // The bar is a controller of its own inside this island, mounted on its own element.
      const searchRoot = element.querySelector('[data-ui="search-filter"]') as typeof context.root | null
      store.search.mount?.({ ...context, root: searchRoot ?? context.root })
      element.addEventListener('click', store.onClick, { signal: context.lifetime })
      element.addEventListener('submit', onSubmit, { signal: context.lifetime })
    },
    dispose: () => {
      store.confirm.release()
      store.search.dispose?.()
    },
  }
}
