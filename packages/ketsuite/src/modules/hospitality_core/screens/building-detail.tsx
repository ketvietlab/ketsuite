import { randomUUID } from 'node:crypto'
import { ConfirmDialog, Text } from 'faifo-design'
import { RecordScreen } from '../../../ui/index.ts'
import { ConfirmForm } from '../../../ui/confirm-form.tsx'
import { hospitalityScopedHref } from './scoped-href.ts'
import {
  type BuildingDetail,
  buildingForm,
  type BuildingFormValues,
  dataTable,
  DefinitionList,
  emptyState,
  floorColumns,
  type Frame,
  linkButton,
  locationFeedback,
  Section,
  stack,
  type TemplateResult,
  type Translator,
} from './shared.tsx'

export const buildingDetailScreen = (
  _: Translator,
  building: BuildingDetail,
  values: BuildingFormValues,
  locale: string,
  frame: Frame,
  status?: string | null,
  errors: readonly string[] = [],
  options: { canSave: boolean; canLifecycle: boolean; sourceHref: string } = {
    canSave: true,
    canLifecycle: true,
    sourceHref: `/admin/hospitality/buildings/${encodeURIComponent(values.id)}`,
  },
): TemplateResult => {
  const source = new URL(options.sourceHref, 'http://hospitality.local')
  const scoped = (href: string) => hospitalityScopedHref(source, href)
  const query = `lang=${encodeURIComponent(locale)}`
  const propertyName = building.property?.name ?? building.property?.code ?? building.propertyId
  const activeFloors = building.floors.filter((row) => row.active)
  const activeRooms = building.rooms.filter((row) => row.active)
  const blocked = building.active && (activeFloors.length > 0 || activeRooms.length > 0)
  const decision = building.active ? 'archive' : 'restore'
  const actionLabel = _(`hospitality_core.building.action.${decision}`)
  const current = new URL(source)
  current.searchParams.delete('confirm')
  const closeHref = current.pathname + current.search
  current.searchParams.set('confirm', decision)
  const confirmationHref = current.pathname + current.search
  return (
    <RecordScreen
      translator={_}
      title={building.name}
      frame={{ ...frame, chrome: null }}
      meta={<Text variant="bodySm">{`${building.code} · ${propertyName}`}</Text>}
      actions={linkButton({
        label: _('hospitality_core.building.action.back'),
        href: scoped(
          `/admin/hospitality/properties/${encodeURIComponent(building.propertyId)}?section=structure&${query}`,
        ),
        variant: 'tertiary',
        icon: 'chevron-left',
      })}
      body={stack([
        locationFeedback(_, 'building', status, errors),
        <Section
          title={_('hospitality_core.building.section.information')}
          body={
            <DefinitionList
              title={building.name}
              items={[
                { key: 'property', term: _('hospitality_core.building.field.property'), value: propertyName },
                { key: 'code', term: _('hospitality_core.building.field.code'), value: building.code },
                {
                  key: 'floors',
                  term: _('hospitality_core.room.metric.floors'),
                  value: String(activeFloors.length),
                },
                { key: 'rooms', term: _('hospitality_core.metric.rooms'), value: String(activeRooms.length) },
                {
                  key: 'status',
                  term: _('hospitality_core.col.status'),
                  value: _(
                    building.active ? 'hospitality_core.value.active' : 'hospitality_core.value.inactive',
                  ),
                },
              ]}
            />
          }
        />,
        <Section
          title={_('hospitality_core.building.section.settings')}
          description={_('hospitality_core.building.section.settingsHint')}
          body={buildingForm(_, values, locale, options.canSave, options.sourceHref)}
        />,
        <Section
          title={_('hospitality_core.building.section.floors')}
          body={
            building.floors.length
              ? dataTable(_, {
                  columns: floorColumns(_),
                  rows: building.floors,
                  id: (row) => row.id,
                  rowHref: (row) =>
                    scoped(
                      `/admin/hospitality/properties/${encodeURIComponent(building.propertyId)}?section=structure&record=hospitality.floor:${encodeURIComponent(row.id)}&${query}`,
                    ),
                })
              : emptyState(
                  _('hospitality_core.building.empty.floors'),
                  _('hospitality_core.building.empty.floorsHint'),
                )
          }
        />,
        options.canLifecycle ? (
          <Section
            title={_('hospitality_core.building.section.lifecycle')}
            description={_('hospitality_core.building.section.lifecycleHint')}
            body={linkButton({
              label: actionLabel,
              href: confirmationHref,
              variant: building.active ? 'destructive' : 'secondary',
            })}
          />
        ) : null,
        options.canLifecycle && source.searchParams.get('confirm') === decision ? (
          <>
            <ConfirmForm
              id="building-lifecycle-form"
              action={scoped(
                `/admin/hospitality/buildings/${encodeURIComponent(building.id)}/archive?${query}`,
              )}
              fields={{
                action: decision,
                propertyId: building.propertyId,
                expectedVersion: String(building.version ?? 0),
                expectedPropertyVersion: String(building.property?.version ?? 0),
                requestKey: randomUUID(),
              }}
            />
            <ConfirmDialog
              id="building-lifecycle-confirm"
              title={actionLabel}
              message={_(
                building.active
                  ? 'hospitality_core.building.section.lifecycleHint'
                  : 'hospitality_core.propertyWorkbench.restoreHint',
              )}
              closeHref={closeHref}
              closeLabel={_('hospitality_core.action.cancel')}
              confirmLabel={actionLabel}
              confirmForm="building-lifecycle-form"
              confirmDisabled={Boolean(blocked)}
            />
          </>
        ) : null,
      ])}
    />
  )
}
