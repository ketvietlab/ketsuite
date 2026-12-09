import { Field, FormGrid, Notice, Section, Stack, Text } from 'faifo-design'
import type { FieldProps } from 'faifo-design'

const fieldLabels: Record<string, string> = {
  code: 'code',
  name: 'name',
  type: 'type',
  feeRule: 'feeRule',
  description: 'description',
  freeCancellationHours: 'freeHours',
  penaltyPercent: 'penalty',
  active: 'activePolicy',
}

/** The overlay owns the surface; peer form/history groups own no additional frame. */
export function policyForm(options: {
  id: string
  fields: readonly FieldProps[]
  record: Record<string, unknown>
  creating: boolean
  locale: 'vi' | 'en'
  timezone: string
  t: (key: string) => string
}) {
  const { t } = options
  const history = Array.isArray(options.record.history)
    ? (options.record.history.slice(0, 20) as Array<Record<string, unknown>>)
    : []
  const at = (raw: unknown) => {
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
        <Section
          id={`${options.id}-conditions`}
          title={t('hospitality_core.collection.policyConditions')}
          description={t('hospitality_core.collection.feeRuleHint')}
          body={
            <Stack
              items={[
                <FormGrid columns={3} items={options.fields.map(Field)} />,
                <Notice
                  tone="info"
                  title={t('hospitality_core.collection.policySnapshotTitle')}
                  message={t('hospitality_core.collection.policySnapshotHint')}
                />,
              ]}
            />
          }
        />,
        !options.creating ? (
          <Section
            id={`${options.id}-history`}
            title={t('hospitality_core.catalogue.history')}
            description={t('hospitality_core.collection.policyHistoryZone').replace(
              '{timezone}',
              options.timezone,
            )}
            body={
              history.length ? (
                <Stack
                  divided
                  items={history.map((entry, index) => {
                    const changed = Array.isArray(entry.changedFields)
                      ? (entry.changedFields.filter(
                          (field) => typeof field === 'string' && Object.hasOwn(fieldLabels, field),
                        ) as string[])
                      : []
                    const actor = entry.actorName
                      ? String(entry.actorName)
                      : t(
                          entry.actorId
                            ? 'hospitality_core.collection.rateHistory.formerActor'
                            : 'hospitality_core.propertyWorkbench.system',
                        )
                    return (
                      <Section
                        id={`${options.id}-history-${String(entry.id ?? index)}`}
                        title={t(
                          entry.created
                            ? 'hospitality_core.collection.policyCreated'
                            : 'hospitality_core.collection.policyUpdated',
                        )}
                        description={`${at(entry.occurredAt)} · ${actor}`}
                        body={
                          <Text variant="bodySm">
                            {changed.length
                              ? changed
                                  .map((field) => t(`hospitality_core.collection.${fieldLabels[field]}`))
                                  .join(' · ')
                              : t('hospitality_core.collection.policyHistoryRecorded')}
                          </Text>
                        }
                      />
                    )
                  })}
                />
              ) : (
                <Text variant="bodySm">{t('hospitality_core.catalogue.historyEmpty')}</Text>
              )
            }
          />
        ) : null,
      ]}
    />
  )
}
