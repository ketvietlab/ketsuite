import {
  CardGrid,
  type Choice,
  choices,
  dataTable,
  emptyState,
  formatMoney,
  type Frame,
  WorkspaceScreen,
  Metric,
  nightAuditColumns,
  nightAuditFeedback,
  type NightAuditPreview,
  type NightAuditRow,
  RecordForm,
  Section,
  stack,
  type TemplateResult,
  type Translator,
} from './shared.tsx'
import { Surface, RecordForm as NativeRecordForm } from 'faifo-design'

export const nightAuditScreen = (
  _: Translator,
  data: {
    properties: Choice[]
    propertyId?: string
    auditDate: string
    today: string
    preview?: NightAuditPreview
    runs: NightAuditRow[]
    workbench?: TemplateResult
    scopeFields?: Record<string, string | string[]>
  },
  locale: string,
  frame: Frame,
  state?: string | null,
): TemplateResult => {
  if (!data.propertyId)
    return (
      <WorkspaceScreen
        translator={_}
        title={_('hospitality_core.screen.nightAudit.title')}
        frame={frame}
        body={emptyState(
          _('hospitality_core.nightAudit.empty.property'),
          _('hospitality_core.nightAudit.empty.propertyHint'),
        )}
      />
    )
  const lang = { ...data.scopeFields, lang: locale }
  return (
    <WorkspaceScreen
      translator={_}
      title={_('hospitality_core.screen.nightAudit.title')}
      frame={frame}
      body={stack([
        nightAuditFeedback(_, state),
        <Surface
          title={_('hospitality_core.nightAudit.section.selection')}
          body={
            <NativeRecordForm
              id="hospitality-audit-selection"
              action="/admin/hospitality/night-audit"
              method="get"
              submitLabel={_('hospitality_core.nightAudit.action.preview')}
              submitVariant="secondary"
              hidden={lang}
              fields={[
                {
                  id: 'hospitality-audit-property',
                  name: 'property',
                  label: _('hospitality_core.menu.properties'),
                  type: 'select',
                  value: data.propertyId,
                  options: choices(data.properties),
                  required: true,
                  layout: 'inline',
                },
                {
                  id: 'hospitality-audit-date',
                  name: 'auditDate',
                  label: _('hospitality_core.nightAudit.field.auditDate'),
                  type: 'date',
                  width: 'sm',
                  layout: 'inline',
                  value: data.auditDate,
                  max: data.today,
                  required: true,
                },
              ]}
            />
          }
        />,
        data.preview ? (
          <CardGrid
            items={[
              {
                id: 'in-house',
                label: _('hospitality_core.nightAudit.metric.inHouse'),
                value: data.preview.inHouseCount,
                tone: 'neutral' as const,
              },
              {
                id: 'room-nights',
                label: _('hospitality_core.nightAudit.metric.roomNights'),
                value: data.preview.roomNightCount ?? 0,
                tone: 'neutral' as const,
              },
              {
                id: 'held-arrivals',
                label: _('hospitality_core.nightAudit.metric.heldArrivals'),
                value: data.preview.heldCount ?? 0,
                tone: 'neutral' as const,
              },
              {
                id: 'services',
                label: _('hospitality_core.nightAudit.metric.servicesDue'),
                value: data.preview.serviceDue,
                tone: 'neutral' as const,
              },
              {
                id: 'rent',
                label: _('hospitality_core.nightAudit.metric.rentDue'),
                value: data.preview.rentDue,
                tone: 'neutral' as const,
              },
              {
                id: 'night-audit-amount',
                label: _('hospitality_core.nightAudit.metric.estimated'),
                value: formatMoney(_, data.preview.estimatedAmount),
                tone: 'neutral' as const,
              },
            ]}
            id={(item) => item.id}
            card={(item) => <Metric label={item.label} value={String(item.value)} tone={item.tone} />}
          />
        ) : null,
        data.workbench ?? (
          <Surface
            title={_('hospitality_core.nightAudit.section.run')}
            description={_('hospitality_core.nightAudit.section.runHint')}
            body={
              <RecordForm
                action="/admin/hospitality/night-audit"
                method="post"
                submit={_('hospitality_core.nightAudit.action.run')}
                submitVariant="primary"
                hidden={{
                  ...lang,
                  operation: 'request-night-audit',
                  propertyId: data.propertyId,
                  auditDate: data.auditDate,
                }}
                fields={[]}
              />
            }
          />
        ),
        <Section
          title={_('hospitality_core.nightAudit.section.history')}
          description={_('hospitality_core.nightAudit.section.historyHint')}
          body={
            data.runs.length
              ? dataTable(_, { columns: nightAuditColumns(_, locale), rows: data.runs, id: (row) => row.id })
              : emptyState(
                  _('hospitality_core.nightAudit.empty.runs'),
                  _('hospitality_core.nightAudit.empty.runsHint'),
                )
          }
        />,
      ])}
    />
  )
}
