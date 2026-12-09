import type { Row } from '@ketvietlab/ketjs'
import { Inline, Link, LinkButton, Stack, Text } from 'faifo-design'
import { Section, Surface } from '../../../../ui/client/kit.ts'
import { recordForm as RecordForm } from '../../../../ui/form.tsx'
import { COLLECTION_PATH } from './paths.ts'
import { orderHref, proofHref } from './links.ts'
import { str, type Tools } from './tools.tsx'

const STATES = ['pending', 'held', 'received', 'handed', 'withdrawn', 'rejected']

/** The filter that narrows the queue by fund and state; a plain GET to this address. */
function filter({ answer, funds, label, _ }: Tools) {
  const { links } = answer
  return (
    <Surface
      body={
        <RecordForm
          action={COLLECTION_PATH}
          method="get"
          submit={label('filter')}
          submitVariant="secondary"
          hidden={{ ...links.hidden, lang: _.locale }}
          fields={[
            {
              name: 'fundId',
              label: label('fundId'),
              type: 'select',
              value: links.filter.fundId,
              options: [
                { value: '', label: label('all') },
                ...funds.map((row) => ({ value: str(row.id), label: str(row.name) })),
              ],
            },
            {
              name: 'state',
              label: label('state'),
              type: 'select',
              value: links.filter.state,
              options: [
                { value: '', label: label('all') },
                ...STATES.map((state) => ({ value: state, label: label(state) })),
              ],
            },
          ]}
        />
      }
    />
  )
}

/** The proof of one collection: a link to the stored file, and one to attach it when the reader may. */
function proof(tools: Tools, row: Row) {
  const { answer, label } = tools
  return (
    <Inline
      items={[
        row.proof && /^(https?:\/\/|\/files\/)/.test(str(row.proof)) ? (
          <LinkButton href={str(row.proof)} variant="tertiary" label={label('proof')} />
        ) : null,
        answer.canProof ? (
          <LinkButton
            href={proofHref(answer.links.lang, row.id)}
            variant="tertiary"
            label={label('uploadProof')}
          />
        ) : null,
      ]}
    />
  )
}

/** The collections, newest first, with the filter, the actions that settle a pending one and the pager. */
export function queueSection(tools: Tools) {
  const { answer, label, link, table, amountColumn, stateColumn } = tools
  const { data, links } = answer
  return (
    <Section
      title={label('title')}
      body={
        <Stack
          items={[
            filter(tools),
            table(data.rows as Row[], [
              {
                key: 'order',
                label: label('orderId'),
                cell: (row: Row) => (
                  <Link href={orderHref(links.lang, row.orderId)} label={str(row.orderName)} />
                ),
              },
              { key: 'method', label: label('method'), cell: (row) => label(str(row.method)) },
              amountColumn,
              stateColumn,
              { key: 'custodian', label: label('custodianId'), cell: (row) => str(row.custodianName) },
              { key: 'proof', label: label('uploadProof'), cell: (row) => proof(tools, row) },
              { key: 'reference', label: label('reference'), cell: (row) => str(row.reference) },
              {
                key: 'actions',
                label: '',
                cell: (row) =>
                  row.state === 'pending' ? (
                    <Inline
                      items={
                        Number(row.confirmedAmount) > 0
                          ? [link('closeBank', row)]
                          : [link('withdraw', row), link('reject', row)]
                      }
                    />
                  ) : (
                    ''
                  ),
              },
            ]),
            <Inline
              items={[
                <Text variant="bodyMd">
                  {str(data.total)} · {str(data.page)} / {str(data.pages)}
                </Text>,
                links.previous ? (
                  <LinkButton href={links.previous} variant="tertiary" label={label('previous')} />
                ) : null,
                links.next ? <LinkButton href={links.next} variant="tertiary" label={label('next')} /> : null,
              ]}
            />,
          ]}
        />
      }
    />
  )
}
