import type { Translator } from '@ketvietlab/ketjs'
import { html, renderIsland, trustedMarkup } from '@ketvietlab/ketjs-view'
import { LinkButton } from 'faifo-design'
import { ListPage, shell } from '../../../../ui/index.ts'
import type { Frame } from '../../../../ui/index.ts'
import { HELP } from '../../../product_backend/screens/help-words.ts'
import { screenProps } from '../period/shell-props.ts'
import { PRODUCT_ANALYSIS_ISLAND, ANALYSIS_READ_PATH } from './paths.ts'
import { ProductAnalysisHelp } from './product-help.tsx'
import { productAnalysisIsland } from './product-view.tsx'

/**
 * The server document of one product's sales (P32): the frame, the title, the way back to the
 * product and the guide. The product's name and its rows come from the island's read.
 */
export function productAnalysisShell(_: Translator, frame: Frame, url: URL, productHref: string | null) {
  const props = screenProps(_, url, 'product-analysis', ANALYSIS_READ_PATH)
  const body = html`${trustedMarkup(
    renderIsland(PRODUCT_ANALYSIS_ISLAND, productAnalysisIsland, props, { tag: 'div', key: ['key'] }),
  )}`
  return shell(
    _,
    _('sale_backend.analysis.title'),
    <>
      <ListPage
        variant="operational"
        frame={frame}
        title={_('sale_backend.analysis.title')}
        headerActions={
          productHref ? (
            <LinkButton href={productHref} label={_('sale_backend.analysis.back')} variant="secondary" />
          ) : null
        }
        controls={null}
        body={body}
      />
      <ProductAnalysisHelp lang={props.lang} />
    </>,
    {
      ...frame,
      chrome: null,
      topbar: false,
      ...(frame.applications
        ? { applications: { ...frame.applications, helpLabel: HELP[props.lang].trigger } }
        : {}),
    },
  )
}
