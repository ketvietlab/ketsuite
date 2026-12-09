import type { Row } from '@ketvietlab/ketjs'
import { Inline } from 'faifo-design'
import { Section } from '../../../../ui/client/kit.ts'
import { str, type Tools } from './tools.tsx'

/** The cash hand-ins, each with what its state allows: confirm or reject, or reverse. */
export function handinsSection({ answer, label, money, link, table, amountColumn, stateColumn }: Tools) {
  return (
    <Section
      title={label('handins')}
      body={table(answer.data.handins as Row[], [
        { key: 'reason', label: label('reason'), cell: (row) => str(row.reason) },
        { key: 'expected', label: label('expectedAmount'), cell: (row) => money(row.expectedAmount) },
        { key: 'id', label: label('handins'), cell: (row) => str(row.id) },
        amountColumn,
        stateColumn,
        {
          key: 'actions',
          label: '',
          cell: (row) =>
            row.state === 'submitted' ? (
              <Inline items={[link('approve', row), link('rejectHandin', row)]} />
            ) : row.state === 'received' ? (
              link('reverse', row)
            ) : (
              ''
            ),
        },
      ])}
    />
  )
}
