import type { Translator } from '@faifoapp/ketjs'
import { ActionGroup, DataTable, LinkButton, Notice, Stack } from 'faifo-design'
import { type Frame, ListPage, RecordForm, RecordScreen, Surface, shell } from '../../../../ui/index.ts'
import { PAYMENT_METHODS } from '../payment-methods/paths.ts'
import { paymentDay, paymentMoney } from '../order-payments/display.ts'
import { orderLink, queuePath, RECONCILIATION_PATH } from './paths.ts'
import { iconX } from 'faifo-design/icons'

export type QueueRow = {
  id: string
  orderId: string
  orderName: string
  customer: string
  method: string
  currency: string
  amount: string
  date: string
  actor?: string
  reference?: string
}

export type QueueData = { items: QueueRow[]; hasMore: boolean }
export type Filters = { method?: string; from?: string; to?: string; offset: number }
export const PAGE_SIZE = 30
const labelOf = (_: Translator) => (key: string) => _(`sale_backend.orderPayments.${key}`)
const methodOf = (_: Translator, method: string) => _(`sale_backend.paymentMethod.method.${method}`)

function filterForm(_: Translator, url: URL, filters: Filters) {
  const label = labelOf(_)
  const hidden = Object.fromEntries(
    ['company', 'branch', 'lang'].flatMap((key) => {
      const value = url.searchParams.get(key)
      return value ? [[key, value]] : []
    }),
  )
  return (
    <RecordForm
      action={RECONCILIATION_PATH}
      method="get"
      layout="inline"
      hidden={hidden}
      submit={label('filter')}
      submitVariant="secondary"
      fields={[
        {
          name: 'method',
          type: 'select',
          label: label('method'),
          value: filters.method ?? '',
          options: [
            { value: '', label: label('all') },
            ...PAYMENT_METHODS.map((value) => ({ value, label: methodOf(_, value) })),
          ],
        },
        { name: 'from', type: 'date', label: label('from'), value: filters.from ?? '' },
        { name: 'to', type: 'date', label: label('to'), value: filters.to ?? '' },
      ]}
    />
  )
}

export function paymentQueuePage(
  _: Translator,
  frame: Frame,
  url: URL,
  filters: Filters,
  data: QueueData | null,
  action: { reconcile: boolean; reject: boolean },
) {
  const label = labelOf(_)
  const title = label('reconcileTitle')
  return shell(
    _,
    title,
    <ListPage
      variant="operational"
      frame={{ ...frame, chrome: {} }}
      context={null}
      title={title}
      body={
        <Stack
          items={[
            <Notice tone="info" title={label('steps')} message={label('stepsHint')} announcement="off" />,
            filterForm(_, url, filters),
            data ? (
              <DataTable
                title={label('queue')}
                rows={data.items}
                id={(row) => row.id}
                responsive="stack"
                emptyTitle={label('queueEmpty')}
                emptyMessage={label('queueEmptyHint')}
                columns={[
                  { key: 'id', label: label('id'), kind: 'identifier', cell: (row) => row.id },
                  {
                    key: 'order',
                    label: label('order'),
                    cell: (row) => (
                      <LinkButton
                        variant="tertiary"
                        href={orderLink(url, row.orderId)}
                        label={[row.orderName, row.customer].filter(Boolean).join(' · ')}
                      />
                    ),
                  },
                  { key: 'method', label: label('method'), cell: (row) => methodOf(_, row.method) },
                  {
                    key: 'amount',
                    label: label('amount'),
                    kind: 'currency',
                    align: 'end',
                    cell: (row) => paymentMoney(_.locale, row.amount, row.currency),
                  },
                  {
                    key: 'date',
                    label: label('date'),
                    kind: 'date',
                    cell: (row) => paymentDay(_.locale, row.date),
                  },
                  { key: 'actor', label: label('actor'), cell: (row) => row.actor ?? '—' },
                  { key: 'reference', label: label('reference'), cell: (row) => row.reference ?? '—' },
                  {
                    key: 'actions',
                    label: label('actions'),
                    kind: 'actions',
                    cell: (row) => {
                      const subpath = '/' + encodeURIComponent(row.id)
                      return (
                        <ActionGroup
                          actions={[
                            action.reconcile ? (
                              <RecordForm
                                action={queuePath(url, { subpath: subpath + '/reconcile' })}
                                fields={[]}
                                submit={label('reconcile')}
                                submitVariant="primary"
                                submitSize="compact"
                                inPlace={{ unknownResult: label('unknownResult') }}
                              />
                            ) : null,
                            action.reject ? (
                              <LinkButton
                                href={queuePath(url, { subpath: subpath + '/reject' })}
                                label={label('reject')}
                                variant="tertiary"
                                size="compact"
                                icon={iconX}
                              />
                            ) : null,
                          ]}
                        />
                      )
                    },
                  },
                ]}
              />
            ) : (
              <Notice
                tone="warning"
                title={label('unavailable')}
                message=""
                actions={<LinkButton href={queuePath(url)} label={label('retry')} />}
              />
            ),
            <ActionGroup
              actions={[
                filters.offset ? (
                  <LinkButton
                    label={label('previous')}
                    href={queuePath(url, { offset: Math.max(0, filters.offset - PAGE_SIZE) })}
                  />
                ) : null,
                data?.hasMore ? (
                  <LinkButton
                    label={label('next')}
                    href={queuePath(url, { offset: filters.offset + PAGE_SIZE })}
                  />
                ) : null,
              ]}
            />,
          ]}
        />
      }
    />,
    { ...frame, chrome: null, topbar: false },
  )
}

export function paymentDecisionPage(
  _: Translator,
  frame: Frame,
  url: URL,
  action: 'reconcile' | 'reject',
  reason: string,
  errors: string[],
  reasonError?: string,
) {
  const label = labelOf(_)
  return (
    <RecordScreen
      translator={_}
      title={label(action)}
      frame={frame}
      body={
        <Surface
          body={
            <RecordForm
              id="sale-payment-decision"
              action={`${url.pathname}${url.search}`}
              submit={label(action)}
              submitVariant="primary"
              inPlace={{ unknownResult: label('unknownResult') }}
              fields={
                action === 'reject'
                  ? [
                      {
                        name: 'reason',
                        label: label('reason'),
                        type: 'textarea',
                        value: reason,
                        required: true,
                        span: 'full',
                        error: reasonError,
                      },
                    ]
                  : []
              }
              errors={errors}
              cancelHref={queuePath(url)}
              cancelLabel={label('close')}
            />
          }
        />
      }
    />
  )
}
