import type { Translator } from '@ketvietlab/ketjs'
import type { JSXChild, TemplateResult } from '@ketvietlab/ketjs-view'
import { collectionActions, designSystem, ListPage, shell } from '../../../../ui/index.ts'
import type { Frame } from '../../../../ui/index.ts'
import { SalesOrdersHelp } from './help.tsx'

export type OrdersScreenOptions = {
  /** The list's three islands (`rowListIslands(orderListProps(...))`). */
  islands: { controls: JSXChild; body: JSXChild; footer: JSXChild }
  /** The variant the list is narrowed to (P32), and the way back to every order. */
  narrowedTo?: { label: string; clearHref: string }
  lang: 'vi' | 'en'
}

/** The sales orders document: the title, the variant notice if any, then the islands that read the rest. */
export const ordersScreen = (_: Translator, frame: Frame, options: OrdersScreenOptions): TemplateResult =>
  shell(
    _,
    _('sale_backend.orders.title'),
    <>
      <ListPage
        variant="operational"
        frame={frame}
        title={_('sale_backend.orderList.title')}
        actions={collectionActions(_, frame)}
        controls={options.islands.controls}
        footer={options.islands.footer}
        body={
          options.narrowedTo ? (
            <designSystem.Stack
              items={[
                <designSystem.Notice
                  tone="info"
                  title={_('sale_backend.orderList.byVariant.title', { variant: options.narrowedTo.label })}
                  message={_('sale_backend.orderList.byVariant.message')}
                  actions={
                    <designSystem.LinkButton
                      href={options.narrowedTo.clearHref}
                      label={_('sale_backend.orderList.byVariant.clear')}
                      variant="secondary"
                    />
                  }
                />,
                options.islands.body,
              ]}
            />
          ) : (
            options.islands.body
          )
        }
      />
      <SalesOrdersHelp lang={options.lang} />
    </>,
    { ...frame, chrome: null, topbar: false },
  )
