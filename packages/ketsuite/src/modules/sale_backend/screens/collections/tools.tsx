// What every section of the workspace draws with: the words, the money, the action links and the table.

import type { Translator } from '@ketvietlab/ketjs'
import type { Row } from '@ketvietlab/ketjs'
import { LinkButton, Text } from 'faifo-design'
import { dataTable, formatMoney, Surface } from '../../../../ui/client/kit.ts'
import type { Column } from '../../../../ui/client/kit.ts'
import type { CollectionAction } from './forms.ts'
import { actionHref } from './links.ts'
import type { CollectionsAnswer } from './types.ts'

export const str = (value: unknown) => String(value ?? '')

export type Tools = {
  _: Translator
  answer: CollectionsAnswer
  funds: Row[]
  label: (key: string) => string
  money: (value: unknown) => string
  href: (action: CollectionAction, row?: Row) => string
  /** The action's button, or nothing when the reader may not open it. */
  link: (action: CollectionAction, row?: Row) => ReturnType<typeof LinkButton> | ''
  table: (rows: Row[], columns: Column<Row>[]) => ReturnType<typeof dataTable> | ReturnType<typeof Surface>
  stateColumn: Column<Row>
  amountColumn: Column<Row>
}

export function toolsOf(_: Translator, answer: CollectionsAnswer): Tools {
  const { data, permissions, links } = answer
  const label = (key: string) => _(`sale_backend.collection.${key}`)
  const money = (value: unknown) =>
    formatMoney(
      _,
      str(value) || '0',
      str(data.currency ?? (data.totals as Row | undefined)?.currency ?? 'VND'),
    )
  const href = (action: CollectionAction, row: Row = {}) => actionHref(links, action, row)
  return {
    _,
    answer,
    funds: (data.funds as Row[]) ?? [],
    label,
    money,
    href,
    link: (action, row) =>
      permissions[action] ? (
        <LinkButton href={href(action, row)} variant="tertiary" label={label(action)} />
      ) : (
        ''
      ),
    table: (rows, columns) =>
      rows.length ? (
        dataTable(_, {
          rows,
          id: (row) => str(row.id),
          responsive: 'stack',
          columns: columns.map((column) =>
            column.align === 'end' ? { ...column, kind: 'currency', width: 'medium', wrap: false } : column,
          ),
        })
      ) : (
        <Surface body={<Text variant="bodyMd">{label('noRecords')}</Text>} />
      ),
    stateColumn: { key: 'state', label: label('state'), cell: (row) => label(str(row.state)) },
    amountColumn: { key: 'amount', label: label('amount'), align: 'end', cell: (row) => money(row.amount) },
  }
}
