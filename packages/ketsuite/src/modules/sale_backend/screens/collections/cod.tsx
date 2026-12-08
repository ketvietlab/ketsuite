import type { Row } from '@ketvietlab/ketjs'
import { Section } from '../../../../ui/client/kit.ts'
import { str, type Tools } from './tools.tsx'

/** The batch handover receipts, with the advance each shipment carried. */
export function handoversSection({ answer, label, money, table }: Tools) {
  return (
    <Section
      title={label('handovers')}
      body={table(answer.data.handovers as Row[], [
        { key: 'date', label: label('date'), cell: (row) => str(row.date) },
        {
          key: 'shipments',
          label: label('reference'),
          cell: (row) =>
            (row.shipments as Row[])
              .map((item) => `${str(item.name)} · ${money(item.advanceAmount)}`)
              .join(' / '),
        },
        { key: 'advance', label: label('advanceAmount'), cell: (row) => money(row.advanceAmount) },
      ])}
    />
  )
}

/** Advances waiting for the delivery outcome, each with the action that changes how it is collected. */
export function advancesSection({ answer, label, money, link, table }: Tools) {
  return (
    <Section
      title={label('advances')}
      body={table(answer.data.advances as Row[], [
        { key: 'name', label: label('reference'), cell: (row) => str(row.name) },
        { key: 'date', label: label('date'), cell: (row) => str(row.handedDate) },
        { key: 'advance', label: label('advanceAmount'), cell: (row) => money(row.advanceAmount) },
        { key: 'action', label: '', cell: (row) => link('cod', row) },
      ])}
    />
  )
}
