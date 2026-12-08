import type { Translator } from '@ketvietlab/ketjs'
import type { JSXChild, TemplateResult } from '@ketvietlab/ketjs-view'
import { collectionActions, LinkButton, ListPage, shell } from '../../../../ui/index.ts'
import type { Frame } from '../../../../ui/index.ts'
import { SaleOrderHelp } from '../order/help.tsx'

export type QuotationsScreenOptions = {
  /** The list's three islands (`rowListIslands(quotationListProps(...))`). */
  islands: { controls: JSXChild; body: JSXChild; footer: JSXChild }
  /** Localized `/admin/sales/quotations/new` URL with the list as its way back; null without permission. */
  createHref: string | null
  lang: 'vi' | 'en'
}

/** The quotations document: the title and its create action, then the islands that read the rest. */
export const quotationsScreen = (
  _: Translator,
  frame: Frame,
  options: QuotationsScreenOptions,
): TemplateResult =>
  shell(
    _,
    _('sale_backend.quotations.title'),
    <>
      <ListPage
        variant="operational"
        frame={frame}
        title={_('sale_backend.quotation.title')}
        headerActions={
          options.createHref ? (
            <LinkButton label={_('sale_backend.action.create')} href={options.createHref} variant="primary" />
          ) : null
        }
        actions={collectionActions(_, frame)}
        controls={options.islands.controls}
        body={options.islands.body}
        footer={options.islands.footer}
      />
      <SaleOrderHelp lang={options.lang} />
    </>,
    { ...frame, chrome: null, topbar: false },
  )
