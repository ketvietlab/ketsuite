// The collection card: the order's received, pending and remaining totals when the company
// collects payment on the order, with the way to the collections workspace.

import { DescriptionList, LinkButton, Stack, Surface } from 'faifo-design'
import type { Context } from './shared.tsx'
import type { Row } from './types.ts'

export const collectionCard = (c: Context) => (
  <Surface
    title={c.t('sale_backend.collection.title')}
    body={
      <Stack
        items={[
          <DescriptionList
            items={Object.entries((c.data.record.collectionTotals as Row) ?? {})
              .filter(([key]) => key !== 'currency')
              .map(([key, value]) => ({
                id: key,
                label: c.t(
                  `sale_backend.collection.${key === 'received' ? 'receivedTotal' : key === 'pending' ? 'pendingTotal' : key}`,
                ),
                value: String(value),
              }))}
          />,
          <LinkButton
            href={`/admin/sales/collections?orderId=${encodeURIComponent(String(c.data.record.id))}&lang=${c.data.lang}`}
            variant="secondary"
            label={c.t('sale_backend.collection.title')}
          />,
        ]}
      />
    }
  />
)
