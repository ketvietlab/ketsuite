import type { Translator } from '@ketvietlab/ketjs'
import { html, renderIsland, trustedMarkup } from '@ketvietlab/ketjs-view'
import { WorkspacePage, shell } from '../../../../ui/index.ts'
import type { Frame } from '../../../../ui/index.ts'
import { HELP } from '../../../product_backend/screens/help-words.ts'
import { screenProps } from '../period/shell-props.ts'
import { AnalysisHelp } from './help.tsx'
import { ANALYSIS_ISLAND, ANALYSIS_READ_PATH } from './paths.ts'
import { analysisIsland } from './view.tsx'

/** The server document of the company analysis: the frame, the title and the guide; the island reads the figures. */
export function analysisShell(_: Translator, frame: Frame, url: URL) {
  const props = screenProps(_, url, 'analysis', ANALYSIS_READ_PATH)
  const body = html`${trustedMarkup(renderIsland(ANALYSIS_ISLAND, analysisIsland, props, { tag: 'div', key: ['key'] }))}`
  return shell(
    _,
    _('sale_backend.report.analysis'),
    <>
      <WorkspacePage
        variant="operational"
        frame={frame}
        title={_('sale_backend.report.analysis')}
        body={body}
      />
      <AnalysisHelp lang={props.lang} />
    </>,
    {
      ...frame,
      topbar: false,
      ...(frame.applications
        ? { applications: { ...frame.applications, helpLabel: HELP[props.lang].trigger } }
        : {}),
    },
  )
}
