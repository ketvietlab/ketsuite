import type { Row } from '@ketvietlab/ketjs'
import { Inline, Link, Notice, Stack } from 'faifo-design'
import { Section } from '../../../../ui/client/kit.ts'
import { str, type Tools } from './tools.tsx'

/** The branch funds, with the actions that configure and move them. */
export function fundsSection({ answer, funds, label, money, href, link, table }: Tools) {
  return (
    <Section
      title={label('funds')}
      body={
        <Stack
          items={[
            <Inline
              items={[
                link('configure'),
                link('codPolicy'),
                link('carrierModes'),
                link('bindPos'),
                link('cashMove'),
                link('count'),
                link('transfer'),
              ]}
            />,
            funds.some((fund) => fund.overLimit) ? (
              <Notice tone="warning" title={label('funds')} message={label('overLimit')} />
            ) : null,
            table(funds, [
              {
                key: 'name',
                label: label('fundId'),
                cell: (row: Row) =>
                  answer.permissions.configure ? (
                    <Link href={href('configure', row)} label={str(row.name)} />
                  ) : (
                    str(row.name)
                  ),
              },
              { key: 'balance', label: label('balance'), align: 'end', cell: (row) => money(row.balance) },
              { key: 'limit', label: label('cashLimit'), align: 'end', cell: (row) => money(row.cashLimit) },
            ]),
          ]}
        />
      }
    />
  )
}
