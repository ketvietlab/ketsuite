import { Badge, DataTable, FormattedMoney, Stack, Text } from 'faifo-design'
import type { Translator } from '@ketvietlab/ketjs'

type Fee = Record<string, unknown>

/** Published fee records are read here; each record keeps its own authorized editor. */
export function propertyFees(
  _: Translator,
  rows: Fee[],
  locale: string,
  currency: string | null | undefined,
  editHref?: (row: Fee) => string,
) {
  const t = (key: string) => _(`hospitality_core.propertyWorkbench.${key}`)
  const validCurrency = typeof currency === 'string' && /^[A-Z]{3}$/.test(currency)
  return (
    <DataTable
      label={t('fees')}
      rows={rows}
      id={(row) => String(row.id)}
      rowHref={editHref}
      responsive="stack"
      gutter="compact"
      emptyTitle={t('feesEmpty')}
      emptyMessage={t('feesHint')}
      columns={[
        {
          key: 'name',
          label: t('feeName'),
          priority: 'primary',
          cell: (row) => (
            <Stack
              gap="tight"
              items={[
                <Text variant="bodySm" fontWeight="medium">
                  {String(row.name)}
                </Text>,
                row.description ? (
                  <Text variant="bodySm" tone="muted">
                    {String(row.description)}
                  </Text>
                ) : null,
              ]}
            />
          ),
        },
        { key: 'type', label: t('feeType'), cell: (row) => t(`fee.${row.chargeType ?? 'other'}`) },
        {
          key: 'amount',
          label: t('amount'),
          kind: 'currency',
          align: 'end',
          cell: (row) =>
            validCurrency ? (
              <FormattedMoney value={String(row.amount)} currency={currency!} locale={locale} />
            ) : (
              <Stack
                gap="tight"
                items={[
                  <Text variant="bodySm" numeric>
                    {String(row.amount)}
                  </Text>,
                  <Text variant="bodyXs" tone="muted">
                    {t('currencyUnavailable')}
                  </Text>,
                ]}
              />
            ),
        },
        { key: 'basis', label: t('basis'), cell: (row) => t(`basis.${row.basis ?? 'per_stay'}`) },
        { key: 'included', label: t('inRoomPrice'), cell: (row) => t(row.included ? 'included' : 'extra') },
        {
          key: 'state',
          label: t('feeState'),
          kind: 'status',
          cell: (row) => (
            <Badge
              label={t(row.active ? 'active' : 'feeInactive')}
              tone={row.active ? 'positive' : 'neutral'}
            />
          ),
        },
      ]}
    />
  )
}
