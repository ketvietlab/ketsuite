import type { Translator } from '@ketvietlab/ketjs'
import type { JSXChild, TemplateResult } from '@ketvietlab/ketjs-view'
import {
  collectionActions,
  collectionControls,
  FormPage,
  ListPage,
  RecordPage,
  shell,
} from '../../../ui/index.ts'
import type { Frame } from '../../../ui/index.ts'

type PageFrameProps = {
  translator: Translator
  title: string
  frame: Frame
  controls?: JSXChild
  body: JSXChild
  headerActions?: JSXChild
  actions?: JSXChild
  footer?: JSXChild
  controlsMode?: 'legacy' | 'islands'
}

export const ListScreenFrame = ({
  translator: _,
  title,
  frame,
  body,
  controls,
  actions,
  headerActions,
  footer,
  controlsMode = 'legacy',
}: PageFrameProps): TemplateResult => {
  return shell(
    _,
    title,
    <ListPage
      variant="operational"
      frame={frame}
      title={title}
      headerActions={headerActions}
      actions={collectionActions(_, frame, actions)}
      controls={controlsMode === 'islands' ? controls : collectionControls(_, title, frame, controls)}
      body={body}
      footer={footer}
    />,
    { ...frame, chrome: null, topbar: false },
  )
}

const recordFrame = (
  { translator: _, title, frame, body }: PageFrameProps,
  legacy: boolean,
): TemplateResult => {
  const actions = collectionActions(_, frame)
  return shell(
    _,
    title,
    legacy ? (
      <FormPage variant="operational" frame={frame} title={title} actions={actions} body={body} />
    ) : (
      // The Hospitality shell already says where the reader is; the record page adds no second trail.
      <RecordPage variant="operational" context={null} title={title} actions={actions} body={body} />
    ),
    { ...frame, chrome: null, topbar: false },
  )
}

/** Compatibility for older detail renderers; new durable forms use the canonical RecordPage. */
export const FormScreenFrame = (props: PageFrameProps): TemplateResult => recordFrame(props, true)
export const RecordScreenFrame = (props: PageFrameProps): TemplateResult => recordFrame(props, false)
