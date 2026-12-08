import { marked } from 'marked'
import type { TemplateResult } from '@ketvietlab/ketjs-view'
import { HelpDrawer, MarkdownContent } from 'faifo-design'
import { HELP } from '../../../product_backend/screens/help-words.ts'

/** One screen's guide in the Help drawer, in the reader's language; every report screen draws it this way. */
export const GuideDrawer = ({
  id,
  lang,
  guide,
}: {
  id: string
  lang: 'vi' | 'en'
  guide: { title: string; source: string }
}): TemplateResult => {
  const words = HELP[lang]
  return (
    <HelpDrawer
      id={id}
      label={words.label}
      title={guide.title}
      closeLabel={words.close}
      body={
        <MarkdownContent
          source={guide.source}
          lexer={marked.lexer}
          headingOffset={1}
          labels={{
            diagram: words.diagram,
            table: words.table,
            source: words.source,
            loading: words.loading,
            error: words.error,
          }}
        />
      }
    />
  )
}
