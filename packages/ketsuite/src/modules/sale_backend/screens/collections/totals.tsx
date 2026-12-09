import type { Row } from '@ketvietlab/ketjs'
import { DescriptionList } from 'faifo-design'
import { Surface } from '../../../../ui/client/kit.ts'
import type { Tools } from './tools.tsx'

/** The three figures of the workspace: received, pending and remaining. */
export function totalsSection({ answer, label, money }: Tools) {
  const totals = answer.data.totals as Row | undefined
  if (!totals) return null
  const names = { received: 'receivedTotal', pending: 'pendingTotal', remaining: 'remaining' }
  return (
    <Surface
      body={
        <DescriptionList
          items={(['received', 'pending', 'remaining'] as const).map((key) => ({
            id: key,
            label: label(names[key]),
            value: money(totals[key]),
          }))}
        />
      }
    />
  )
}
