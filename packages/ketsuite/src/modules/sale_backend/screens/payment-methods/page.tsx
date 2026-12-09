import type { Translator } from '@ketvietlab/ketjs'
import { Badge, FaifoTable, Notice, Stack } from 'faifo-design'
import { ListPage, shell } from '../../../../ui/index.ts'
import type { Frame } from '../../../../ui/index.ts'
import { recordModalHref } from '../../../../ui/record-islands.tsx'
import { PAYMENT_METHOD_KIND, PAYMENT_METHOD_PATH } from './paths.ts'
import type { PaymentMethodRow } from './types.ts'

const NAME = (_: Translator, id: string) => _(`sale_backend.paymentMethod.method.${id}`)

/** The four methods as a table: accounting sees and edits the journal and account, sellers only the state. */
export function paymentMethodsScreen(
  _: Translator,
  frame: Frame,
  url: URL,
  rows: PaymentMethodRow[],
  mayConfigure: boolean,
) {
  const t = (key: string) => _(`sale_backend.paymentMethod.${key}`)
  const columns = [
    {
      key: 'method',
      label: t('method'),
      priority: 'primary' as const,
      cell: (row: PaymentMethodRow) => NAME(_, row.id),
    },
    ...(mayConfigure
      ? [
          { key: 'journal', label: t('journal'), cell: (row: PaymentMethodRow) => row.journalName ?? '—' },
          { key: 'account', label: t('account'), cell: (row: PaymentMethodRow) => row.accountName ?? '—' },
        ]
      : []),
    {
      key: 'status',
      label: t('status'),
      cell: (row: PaymentMethodRow) => (
        <Badge
          label={t(row.configured ? 'configured' : 'unconfigured')}
          tone={row.configured ? 'positive' : 'danger'}
        />
      ),
    },
  ]
  return shell(
    _,
    t('title'),
    <ListPage
      variant="operational"
      frame={{ ...frame, chrome: {} }}
      context={null}
      title={t('title')}
      body={
        <Stack
          items={[
            <Notice tone="info" title={t('title')} message={t('intro')} announcement="off" />,
            !mayConfigure ? (
              <Notice
                tone="info"
                title={t('accountingOnly')}
                message={t('accountingOnlyHint')}
                announcement="off"
              />
            ) : null,
            <FaifoTable<PaymentMethodRow>
              columns={columns}
              rows={rows}
              id={(row) => row.id}
              rowHref={
                mayConfigure
                  ? (row) =>
                      recordModalHref(url.pathname + url.search, { kind: PAYMENT_METHOD_KIND, id: row.id })
                  : undefined
              }
              responsive="stack"
              labels={{ region: t('title'), empty: t('empty'), emptyHint: t('emptyHint') } as never}
            />,
          ]}
        />
      }
    />,
    { ...frame, chrome: null, topbar: false },
  )
}

export { PAYMENT_METHOD_PATH }
