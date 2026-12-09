import { Section, Stack, Text } from 'faifo-design'

import { RecordNavigationLink } from '../../../ui/client/record-form.tsx'

const events: Record<string, string> = {
  saveRoom: 'propertyWorkbench.event.saveRoom',
  archiveRoom: 'propertyWorkbench.event.archiveRoom',
  saveRoomType: 'propertyWorkbench.event.saveRoomType',
  archiveRoomType: 'propertyWorkbench.event.archiveRoomType',
}

/** Existing property-scoped action history; no invented field-level legacy differences. */
export function catalogueRelated(options: {
  record: Record<string, unknown>
  related?: { content?: string; operations?: string }
  locale: 'vi' | 'en'
  timezone: string
  t: (key: string) => string
}) {
  const { t } = options
  const history = (
    Array.isArray(options.record.history) ? (options.record.history as Array<Record<string, unknown>>) : []
  )
    .slice(0, 20)
    .filter(
      (row) =>
        row && typeof row === 'object' && typeof row.action === 'string' && Object.hasOwn(events, row.action),
    )
  const instant = (raw: unknown) => {
    try {
      return new Intl.DateTimeFormat(options.locale === 'en' ? 'en-GB' : 'vi', {
        dateStyle: 'short',
        timeStyle: 'short',
        timeZone: options.timezone,
      }).format(new Date(String(raw)))
    } catch {
      return '—'
    }
  }
  return (
    <Stack
      divided
      items={[
        options.related?.content || options.related?.operations ? (
          <Section
            title={t('hospitality_core.catalogue.related')}
            body={
              <Stack
                items={[
                  options.related.content ? (
                    <RecordNavigationLink
                      returnToRecord
                      label={t('hospitality_core.catalogue.openContent')}
                      href={options.related.content}
                    />
                  ) : null,
                  options.related.operations ? (
                    <RecordNavigationLink
                      returnToRecord
                      label={t('hospitality_core.room.action.openHousekeeping')}
                      href={options.related.operations}
                    />
                  ) : null,
                ]}
              />
            }
          />
        ) : null,
        <Section
          title={t('hospitality_core.catalogue.history')}
          description={t('hospitality_core.catalogue.historyLimit')}
          body={
            history.length ? (
              <Stack
                items={history.map((entry) => (
                  <Section
                    title={t(`hospitality_core.${events[String(entry.action)]}`)}
                    description={`${instant(entry.occurredAt)} · ${entry.actorName ? String(entry.actorName) : t(entry.actorId ? 'hospitality_core.collection.rateHistory.formerActor' : 'hospitality_core.propertyWorkbench.system')}`}
                    body={
                      typeof entry.active === 'boolean' ? (
                        <Text variant="bodySm">
                          {t(
                            entry.active
                              ? 'hospitality_core.catalogue.restored'
                              : 'hospitality_core.catalogue.archived',
                          )}
                        </Text>
                      ) : undefined
                    }
                  />
                ))}
              />
            ) : (
              <Text variant="bodySm">{t('hospitality_core.catalogue.historyEmpty')}</Text>
            )
          }
        />,
      ]}
    />
  )
}
