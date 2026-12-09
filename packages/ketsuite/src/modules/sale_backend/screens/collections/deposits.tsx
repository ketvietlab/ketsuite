import type { Row } from '@ketvietlab/ketjs'
import { Section } from '../../../../ui/client/kit.ts'
import { str, type Tools } from './tools.tsx'

/** The bank deposits, and the cash counts with the action that books a difference. */
export function transfersSection({ answer, label, link, table, amountColumn, stateColumn }: Tools) {
  return (
    <Section
      title={label('transfers')}
      body={table(answer.data.transfers as Row[], [
        { key: 'id', label: label('transfers'), cell: (row) => str(row.id) },
        amountColumn,
        stateColumn,
        {
          key: 'actions',
          label: '',
          cell: (row) => (row.state === 'transit' ? link('confirmTransfer', row) : ''),
        },
      ])}
    />
  )
}

export function countsSection({ answer, funds, label, money, link, table, stateColumn }: Tools) {
  return (
    <Section
      title={label('counts')}
      body={table(answer.data.counts as Row[], [
        { key: 'date', label: label('date'), cell: (row) => str(row.accountingDate) },
        { key: 'book', label: label('balance'), cell: (row) => money(row.bookBalance) },
        { key: 'actual', label: label('actualBalance'), cell: (row) => money(row.actualBalance) },
        stateColumn,
        {
          key: 'actions',
          label: '',
          cell: (row) =>
            row.state === 'difference'
              ? link('approveCount', {
                  ...row,
                  fundId: funds.find((fund) => `${str(fund.id)}:cash` === row.bankAccountId)?.id,
                })
              : '',
        },
      ])}
    />
  )
}
