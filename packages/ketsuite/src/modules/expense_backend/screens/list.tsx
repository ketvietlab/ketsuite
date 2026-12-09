import { renderIsland, trustedMarkup } from '@ketvietlab/ketjs-view'
import type { Translator } from '@ketvietlab/ketjs'
import { LinkButton, ListPage, shell } from '../../../ui/index.ts'
import type { Frame } from '../../../ui/index.ts'
import { ExpenseHelp } from './help.tsx'
import { HELP } from '../../product_backend/screens/help-words.ts'
import { expenseIslands } from '../list/islands.ts'
import type { Props } from '../list/shared.ts'

export function expensesScreen(
  _: Translator,
  frame: Frame,
  options: { props: Props; createHref: string | null },
) {
  const island = (name: keyof typeof expenseIslands) =>
    trustedMarkup(renderIsland(name, (props) => expenseIslands[name].view!(props as Props), options.props))
  return shell(
    _,
    _('expense.title'),
    <>
      <ListPage
        variant="operational"
        frame={frame}
        title={_('expense.title')}
        headerActions={
          options.createHref ? (
            <LinkButton label={_('expense.create')} href={options.createHref} variant="primary" />
          ) : null
        }
        controls={island('expense.list-controls')}
        body={island('expense.list-results')}
        footer={island('expense.list-footer')}
      />
      {<ExpenseHelp lang={_.locale === 'en' ? 'en' : 'vi'} />}
    </>,
    {
      ...frame,
      chrome: null,
      topbar: false,
      ...(frame.applications
        ? {
            applications: { ...frame.applications, helpLabel: HELP[_.locale === 'en' ? 'en' : 'vi'].trigger },
          }
        : {}),
    },
  )
}
