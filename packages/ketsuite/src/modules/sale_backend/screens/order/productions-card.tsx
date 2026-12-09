// The production orders the order opened (manufacturing M11): each opens on its own page, whose
// Back returns here.

import { Badge, DescriptionList, Inline, Link, Stack, Surface, Text } from 'faifo-design'
import { t } from './shared.tsx'
import type { Context } from './shared.tsx'
import type { OrderProduction } from './types.ts'
import { productionHref } from './urls.ts'

const TONES: Record<string, 'positive' | 'danger' | 'warning'> = {
  done: 'positive',
  cancelled: 'danger',
  in_progress: 'warning',
}

/**
 * Who on the floor last reported use on the order, when and what (D-7: shown, never awaited), with
 * the way to its full log of reports for a reader who may open the order.
 */
const latestReport = (c: Context, latest: NonNullable<OrderProduction['latest']>, href: string | null) => (
  <Stack
    gap="tight"
    items={[
      <Text variant="bodySm">{t(c, 'production.reportedBy', { name: latest.by, at: latest.at })}</Text>,
      ...latest.lines.map((line) => (
        <Text variant="bodySm" tone="muted">
          {line}
        </Text>
      )),
      ...(href
        ? [
            <Link
              label={t(c, 'production.reportLog')}
              href={productionHref(`${href}#manufacturing-order-reports`)}
            />,
          ]
        : []),
    ]}
  />
)

export const productionsCard = (c: Context) => (
  <Surface
    title={t(c, 'production.title')}
    body={
      <Stack
        gap="compact"
        items={[
          <DescriptionList
            columns={1}
            label={t(c, 'production.title')}
            items={(c.data.productions ?? []).map((row) => ({
              id: `production-${row.id}`,
              label: [row.productName, row.quantity].filter(Boolean).join(' · '),
              value: (
                <Stack
                  gap="compact"
                  items={[
                    row.href ? <Link label={row.name} href={productionHref(row.href)} /> : row.name,
                    <Inline
                      gap="tight"
                      wrap
                      items={[
                        <Badge label={row.stateLabel} tone={TONES[row.state] ?? 'neutral'} size="small" />,
                        ...(row.short
                          ? [<Badge label={t(c, 'production.short')} tone="warning" size="small" />]
                          : []),
                        ...(!row.reported && row.state !== 'cancelled'
                          ? [<Badge label={t(c, 'production.notReported')} tone="neutral" size="small" />]
                          : []),
                      ]}
                    />,
                    ...(row.latest ? [latestReport(c, row.latest, row.href)] : []),
                  ]}
                />
              ),
            }))}
          />,
          <Text variant="bodySm" tone="muted">
            {t(c, 'production.hint')}
          </Text>,
        ]}
      />
    }
  />
)
