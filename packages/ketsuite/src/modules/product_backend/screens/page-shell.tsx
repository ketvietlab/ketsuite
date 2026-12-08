import { marked } from 'marked'
import type { Translator } from '@ketvietlab/ketjs'
import type { JSXChild, TemplateResult } from '@ketvietlab/ketjs-view'
import { HelpDrawer, MarkdownContent } from 'faifo-design'
import { shell } from '../../../ui/index.ts'
import type { Frame } from '../../../ui/index.ts'
import { HELP } from './help-words.ts'
import { templatePageHelp } from './template/help.ts'
import { variantPageHelp } from './variant/help.ts'

type PageGuide = Record<'vi' | 'en', { title: string; source: string }>

/**
 * A record page of this module whose island is the whole page: the island renders the RecordPage,
 * its title and actions, so the shell adds no top bar or title of its own. The page's guide sits
 * beside it in the content slot, opened from the rail's Help.
 */
const recordPageScreen =
  (helpId: string, guides: PageGuide) =>
  (_: Translator, title: string, island: JSXChild, frame: Frame, lang: 'vi' | 'en'): TemplateResult => {
    const words = HELP[lang]
    const guide = guides[lang]
    return shell(
      _,
      title,
      <>
        {island}
        <HelpDrawer
          id={helpId}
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
      </>,
      {
        ...frame,
        topbar: false,
        titled: false,
        ...(frame.applications ? { applications: { ...frame.applications, helpLabel: words.trigger } } : {}),
      },
    )
  }

/** A product template's own page, the `product.template-page` island (template/page.tsx). */
export const templatePageScreen = recordPageScreen('product-template-help', templatePageHelp)

/** A variant's own page, the `product.variant-page` island (variant/page.tsx). */
export const variantPageScreen = recordPageScreen('product-variant-help', variantPageHelp)
