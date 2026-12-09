import { DescriptionList, Section, Stack, Text } from 'faifo-design'

const fieldLabels: Record<string, string> = {
  amount: 'amount',
  rateType: 'rateType',
  mealPlan: 'mealPlan',
  minStay: 'minStay',
  maxStay: 'maxStay',
  minAdvanceDays: 'minAdvanceDays',
  cancellationPolicyId: 'cancellationPolicy',
  isDefault: 'defaultRate',
  active: 'activeRate',
}

export const rateHistory = (options: {
  record: Record<string, unknown>
  locale: 'vi' | 'en'
  timezone: string
  canSave: boolean
  t: (key: string) => string
}) => {
  const { t } = options
  const history = Array.isArray(options.record.history)
    ? (options.record.history as Array<Record<string, unknown>>)
    : []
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
  const display = (field: string, raw: unknown, label: unknown) => {
    if (raw == null || raw === '') return '—'
    if (!['string', 'number', 'boolean'].includes(typeof raw))
      return t('hospitality_core.collection.rateHistory.unknown')
    if (field === 'cancellationPolicyId')
      return label ? String(label) : t('hospitality_core.collection.rateHistory.unknown')
    if (field === 'mealPlan' && ['RO', 'BB', 'HB', 'FB', 'AI'].includes(String(raw)))
      return t(`hospitality_core.mealPlan.${raw}`)
    if (field === 'rateType' && ['nightly', 'hourly', 'weekly', 'monthly'].includes(String(raw)))
      return t(`hospitality_core.record.option.${raw}`)
    if (field === 'active' || field === 'isDefault')
      return t(`hospitality_core.value.${raw === true ? 'yes' : 'no'}`)
    return String(raw)
  }
  return (
    <Stack
      items={[
        !options.canSave ? <Text variant="bodySm">{t('hospitality_core.collection.readOnly')}</Text> : null,
        <Section
          title={t('hospitality_core.collection.rateHistory.title')}
          body={
            history.length ? (
              <Stack
                items={history.map((entry) => {
                  const changes = Array.isArray(entry.changes)
                    ? (entry.changes as Array<Record<string, unknown>>).filter(
                        (change) =>
                          typeof change.field === 'string' && Object.hasOwn(fieldLabels, change.field),
                      )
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
                      title={t(
                        entry.created
                          ? 'hospitality_core.collection.rateHistory.created'
                          : 'hospitality_core.propertyWorkbench.event.saveRatePlan',
                      )}
                      description={`${instant(entry.occurredAt)} · ${actor}`}
                      body={
                        changes.length ? (
                          <DescriptionList
                            columns={1}
                            items={changes.map((change) => ({
                              id: String(change.field),
                              label: t(`hospitality_core.collection.${fieldLabels[String(change.field)]}`),
                              value: `${display(String(change.field), change.before, change.beforeLabel)} → ${display(String(change.field), change.after, change.afterLabel)}`,
                            }))}
                          />
                        ) : undefined
                      }
                    />
                  )
                })}
              />
            ) : (
              <Text variant="bodySm">{t('hospitality_core.collection.rateHistory.empty')}</Text>
            )
          }
        />,
      ]}
    />
  )
}
