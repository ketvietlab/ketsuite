import { marked } from 'marked'
import type { TemplateResult } from '@ketvietlab/ketjs-view'
import { HelpDrawer, MarkdownContent } from 'faifo-design'
import { HELP } from '../../../product_backend/screens/help-words.ts'
import { salesOrdersHelp } from './help-content.ts'

// The sales order list's guide (Help drawer), in Markdown. It describes
// ./columns.ts, ./read.ts and ./routes.ts (/admin/sales/orders); change it with them.

export { salesOrdersHelp } from './help-content.ts'

/** The guide's drawer, beside the list in the content slot. */
export const SalesOrdersHelp = ({ lang }: { lang: 'vi' | 'en' }): TemplateResult => {
  const words = HELP[lang]
  const guide = salesOrdersHelp[lang]
  return (
    <HelpDrawer
      id="sale-orders-help"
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
