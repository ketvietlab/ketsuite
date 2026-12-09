import { html, renderIsland, trustedMarkup } from '@ketvietlab/ketjs-view'
import type { Translator } from '@ketvietlab/ketjs'
import { shell, type Frame } from '../../../ui/index.ts'
import type { RecordPageIslandProps } from '../../../ui/record-islands.tsx'
import { expensePageIsland, expenseSettingsIsland } from '../record/island.ts'
import { HELP } from '../../product_backend/screens/help-words.ts'

/** A spend's page, or the settings page: both are record pages the runtime fills from their context. */
export function expenseRecordScreen(
  _: Translator,
  frame: Frame,
  props: RecordPageIslandProps,
  kind: 'expense' | 'settings' = 'expense',
) {
  const island = kind === 'settings' ? expenseSettingsIsland : expensePageIsland
  const name = kind === 'settings' ? 'expense.settings' : 'expense.record'
  return shell(
    _,
    _(kind === 'settings' ? 'expense.settings' : 'expense.title'),
    html`${trustedMarkup(renderIsland(name, (p) => island.view!(p as unknown as RecordPageIslandProps), props))}`,
    {
      ...frame,
      topbar: false,
      titled: false,
      ...(frame.applications
        ? {
            applications: { ...frame.applications, helpLabel: HELP[_.locale === 'en' ? 'en' : 'vi'].trigger },
          }
        : {}),
    },
  )
}
