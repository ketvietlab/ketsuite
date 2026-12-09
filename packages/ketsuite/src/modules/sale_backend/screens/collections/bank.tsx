import type { Row } from '@ketvietlab/ketjs'
import { Section } from '../../../../ui/client/kit.ts'
import { str, type Tools } from './tools.tsx'

/** Incoming bank transactions with the collections they might settle; only for who may match. */
export function bankSuggestionsSection({ answer, label, money, link, table, amountColumn }: Tools) {
  if (!answer.permissions.match) return null
  return (
    <Section
      title={label('bankSuggestions')}
      body={table(answer.data.transactions as Row[], [
        { key: 'date', label: label('date'), cell: (row) => str(row.bookingDate) },
        amountColumn,
        { key: 'reference', label: label('reference'), cell: (row) => str(row.reference) },
        {
          key: 'suggested',
          label: label('suggestions'),
          cell: (row) =>
            ((row.suggestions as Row[]) ?? [])
              .map((item) => `${str(item.orderName)} · ${money(item.amount)}`)
              .join(' / '),
        },
        { key: 'action', label: '', cell: (row) => link('match', { transactionId: row.id }) },
      ])}
    />
  )
}

/** The matches already made, each with the action that reverses it; only for who may reverse. */
export function bankMatchesSection({ answer, label, link, table }: Tools) {
  if (!answer.permissions.undoMatch) return null
  return (
    <Section
      title={label('bankMatches')}
      body={table(answer.data.bankMatches as Row[], [
        { key: 'date', label: label('date'), cell: (row) => str(row.accountingDate) },
        { key: 'reference', label: label('reference'), cell: (row) => str(row.transactionId) },
        {
          key: 'action',
          label: '',
          cell: (row) => link('undoMatch', { transactionId: row.transactionId }),
        },
      ])}
    />
  )
}
