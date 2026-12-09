import type { Translator } from '@ketvietlab/ketjs'
import { Notice, Stack } from 'faifo-design'
import { bankMatchesSection, bankSuggestionsSection } from './bank.tsx'
import { advancesSection, handoversSection } from './cod.tsx'
import { countsSection, transfersSection } from './deposits.tsx'
import { fundsSection } from './funds.tsx'
import { handinsSection } from './handins.tsx'
import { overdueSection } from './overdue.tsx'
import { queueSection } from './queue.tsx'
import { toolsOf } from './tools.tsx'
import { totalsSection } from './totals.tsx'
import type { CollectionsAnswer } from './types.ts'

/** The workspace once its answer is in: the totals, the funds, the queue and what is owed or matched. */
export function workspaceBody(_: Translator, answer: CollectionsAnswer) {
  const tools = toolsOf(_, answer)
  return (
    <Stack
      items={[
        <Notice tone="info" title={tools.label('title')} message={tools.label('help')} />,
        totalsSection(tools),
        fundsSection(tools),
        queueSection(tools),
        overdueSection(tools),
        bankSuggestionsSection(tools),
        bankMatchesSection(tools),
        handinsSection(tools),
        transfersSection(tools),
        countsSection(tools),
        handoversSection(tools),
        advancesSection(tools),
      ]}
    />
  )
}
