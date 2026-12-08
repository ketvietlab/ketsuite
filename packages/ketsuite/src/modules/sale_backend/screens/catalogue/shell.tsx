import type { Translator } from '@ketvietlab/ketjs'
import type { TemplateResult } from '@ketvietlab/ketjs-view'
import { html, renderIsland, trustedMarkup } from '@ketvietlab/ketjs-view'
import { LinkButton, ListPage } from 'faifo-design'
import { pageTrailFromFrame, shell } from '../../../../ui/index.ts'
import type { Frame } from '../../../../ui/index.ts'
import { saleCatalogue } from '../../../../ui/client/sale-catalogue-view.tsx'
import type { SaleCatalogueProps } from '../../../../ui/client/sale-catalogue-view.tsx'
import { HELP } from '../../../product_backend/screens/help-words.ts'
import { SaleCatalogueHelp } from './help.tsx'
import type { CatalogueLang } from './types.ts'

export type CatalogueScreenOptions = {
  /** The order's name, which the title carries; nothing else of the order or its catalogue. */
  orderName: string
  lang: CatalogueLang
  /** The order the screen came from. */
  backHref: string
  props: SaleCatalogueProps
}

/**
 * The catalogue document: the frame, the title, the way back and the guide. The search, the
 * product grid and the pager are islands that read `sale.getCatalogue` themselves, so the page
 * carries no price, quantity or product.
 */
export const catalogueScreen = (
  _: Translator,
  frame: Frame,
  options: CatalogueScreenOptions,
): TemplateResult => {
  const { props } = options
  const title = options.orderName ? `${props.labels.title} · ${options.orderName}` : props.labels.title!
  const catalogue = html`${trustedMarkup(
    renderIsland('sale.catalogue', saleCatalogue, props, { tag: 'div', key: ['key'] }),
  )}`
  return shell(
    _,
    title,
    <>
      <ListPage
        variant="operational"
        context={pageTrailFromFrame(title, frame)}
        title={title}
        headerActions={<LinkButton label={props.labels.back!} href={options.backHref} />}
        body={catalogue}
      />
      <SaleCatalogueHelp lang={options.lang} />
    </>,
    {
      ...frame,
      topbar: false,
      titled: false,
      ...(frame.applications
        ? { applications: { ...frame.applications, helpLabel: HELP[options.lang].trigger } }
        : {}),
    },
  )
}
