import type { Row } from '@ketvietlab/ketjs'
import { Section } from '../../../../ui/client/kit.ts'
import { str, type Tools } from './tools.tsx'

/** Money still held or pending from earlier days. */
export function overdueSection({ answer, label, table, amountColumn, stateColumn }: Tools) {
  return (
    <Section
      title={label('overdue')}
      body={table(answer.data.overdue as Row[], [
        { key: 'order', label: label('orderId'), cell: (row) => str(row.orderName) },
        amountColumn,
        stateColumn,
        { key: 'person', label: label('custodianId'), cell: (row) => str(row.custodianName) },
        { key: 'days', label: label('ageDays'), cell: (row) => str(row.ageDays) },
      ])}
    />
  )
}
