import { Badge, DescriptionList, Section, Stack, Surface, Text } from 'faifo-design'
import type { Translator } from '@ketvietlab/ketjs'
import type { PropertyWorkbench, Readiness } from './property-workbench.tsx'
import type { PropertyDetail } from './shared.tsx'

/** The same scoped readiness projection as the collection; no second readiness calculation. */
export function propertyReadiness(
  _: Translator,
  property: PropertyDetail,
  data: PropertyWorkbench,
  readiness: Readiness,
) {
  const t = (key: string, params?: Record<string, string | number>) =>
    _(`hospitality_core.propertyWorkbench.${key}`, params)
  return (
    <Surface
      title={t('contentReadiness')}
      body={
        <Stack
          divided
          items={[
            <Stack
              gap="compact"
              items={[
                <Badge
                  label={
                    data.missingContent.length
                      ? t('missingCount', { count: data.missingContent.length })
                      : t('contentReady')
                  }
                  tone={data.missingContent.length ? 'warning' : 'positive'}
                />,
                ...data.missingContent.map((item) => (
                  <Text variant="bodySm">{`${t(`missing.${item.code}`)}${item.name ? ` · ${item.name}` : ''}`}</Text>
                )),
                <Text variant="bodySm" tone="muted">
                  {t(data.missingContent.length ? 'contentMissingHint' : 'contentReadyHint')}
                </Text>,
              ]}
            />,
            <Section
              id="property-overview"
              title={t('summary')}
              body={
                <DescriptionList
                  columns={1}
                  items={[
                    { label: _('hospitality_core.menu.roomTypes'), value: String(readiness.types) },
                    { label: _('hospitality_core.metric.rooms'), value: String(readiness.rooms) },
                    { label: _('hospitality_core.menu.ratePlans'), value: String(readiness.rates) },
                    { label: t('propertyImageCount'), value: String(data.imageCount) },
                    { label: t('staying'), value: String(readiness.staying) },
                    { label: t('upcoming'), value: String(readiness.upcoming) },
                    { label: _('hospitality_core.property.field.timezone'), value: property.timezone },
                  ].map((item, index) => ({ ...item, id: `property-overview-${index}` }))}
                />
              }
            />,
          ]}
        />
      }
    />
  )
}
