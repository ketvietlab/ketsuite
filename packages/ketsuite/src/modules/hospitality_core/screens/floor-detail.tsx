import { randomUUID } from 'node:crypto'
import { ConfirmDialog, Text } from 'faifo-design'
import { RecordScreen } from '../../../ui/index.ts'
import { ConfirmForm } from '../../../ui/confirm-form.tsx'
import { hospitalityScopedHref } from './scoped-href.ts'
import {
  type FloorDetail,
  floorForm,
  type FloorFormValues,
  dataTable,
  DefinitionList,
  emptyState,
  roomColumns,
  type Frame,
  linkButton,
  locationFeedback,
  Section,
  stack,
  type TemplateResult,
  type Translator,
} from './shared.tsx'

export const floorDetailScreen = (
  _: Translator,
  floor: FloorDetail,
  values: FloorFormValues,
  locale: string,
  frame: Frame,
  status?: string | null,
  errors: readonly string[] = [],
  options: { canSave: boolean; canLifecycle: boolean; sourceHref: string } = {
    canSave: true,
    canLifecycle: true,
    sourceHref: `/admin/hospitality/levels/${encodeURIComponent(values.id)}`,
  },
): TemplateResult => {
  const source = new URL(options.sourceHref, 'http://hospitality.local')
  const scoped = (href: string) => hospitalityScopedHref(source, href)
  const query = `lang=${encodeURIComponent(locale)}`
  const propertyName = floor.property?.name ?? floor.property?.code ?? floor.propertyId
  const activeRooms = floor.rooms.filter((row) => row.active)
  const blocked = floor.active && activeRooms.length > 0
  const decision = floor.active ? 'archive' : 'restore'
  const actionLabel = _(`hospitality_core.floor.action.${decision}`)
  const current = new URL(source)
  current.searchParams.delete('confirm')
  const closeHref = current.pathname + current.search
  current.searchParams.set('confirm', decision)
  const confirmationHref = current.pathname + current.search
  return (
    <RecordScreen
      translator={_}
      title={floor.name}
      frame={{ ...frame, chrome: null }}
      meta={<Text variant="bodySm">{`${floor.code} · ${propertyName}`}</Text>}
      actions={linkButton({
        label: _('hospitality_core.floor.action.back'),
        href: scoped(
          `/admin/hospitality/properties/${encodeURIComponent(floor.propertyId)}?section=structure&${query}`,
        ),
        variant: 'tertiary',
        icon: 'chevron-left',
      })}
      body={stack([
        locationFeedback(_, 'floor', status, errors),
        <Section
          title={_('hospitality_core.floor.section.information')}
          body={
            <DefinitionList
              title={floor.name}
              items={[
                { key: 'property', term: _('hospitality_core.floor.field.property'), value: propertyName },
                { key: 'code', term: _('hospitality_core.floor.field.code'), value: floor.code },
                {
                  key: 'building',
                  term: _('hospitality_core.floor.field.building'),
                  value: floor.building?.name ?? floor.buildingId,
                },
                { key: 'rooms', term: _('hospitality_core.metric.rooms'), value: String(activeRooms.length) },
                {
                  key: 'status',
                  term: _('hospitality_core.col.status'),
                  value: _(
                    floor.active ? 'hospitality_core.value.active' : 'hospitality_core.value.inactive',
                  ),
                },
              ]}
            />
          }
        />,
        <Section
          title={_('hospitality_core.floor.section.settings')}
          description={_('hospitality_core.floor.section.settingsHint')}
          body={floorForm(_, values, locale, options.canSave, options.sourceHref)}
        />,
        <Section
          title={_('hospitality_core.floor.section.rooms')}
          body={
            floor.rooms.length
              ? dataTable(_, {
                  columns: roomColumns(_),
                  rows: floor.rooms,
                  id: (row) => row.id,
                  rowHref: (row) =>
                    scoped(
                      `/admin/hospitality/rooms?property=${encodeURIComponent(floor.propertyId)}&record=hospitality.room:${encodeURIComponent(row.id)}&${query}`,
                    ),
                })
              : emptyState(
                  _('hospitality_core.floor.empty.rooms'),
                  _('hospitality_core.floor.empty.roomsHint'),
                )
          }
        />,
        options.canLifecycle ? (
          <Section
            title={_('hospitality_core.floor.section.lifecycle')}
            description={_('hospitality_core.floor.section.lifecycleHint')}
            body={linkButton({
              label: actionLabel,
              href: confirmationHref,
              variant: floor.active ? 'destructive' : 'secondary',
            })}
          />
        ) : null,
        options.canLifecycle && source.searchParams.get('confirm') === decision ? (
          <>
            <ConfirmForm
              id="floor-lifecycle-form"
              action={scoped(`/admin/hospitality/levels/${encodeURIComponent(floor.id)}/archive?${query}`)}
              fields={{
                action: decision,
                propertyId: floor.propertyId,
                expectedVersion: String(floor.version ?? 0),
                expectedPropertyVersion: String(floor.property?.version ?? 0),
                requestKey: randomUUID(),
              }}
            />
            <ConfirmDialog
              id="floor-lifecycle-confirm"
              title={actionLabel}
              message={_(
                floor.active
                  ? 'hospitality_core.floor.section.lifecycleHint'
                  : 'hospitality_core.propertyWorkbench.restoreHint',
              )}
              closeHref={closeHref}
              closeLabel={_('hospitality_core.action.cancel')}
              confirmLabel={actionLabel}
              confirmForm="floor-lifecycle-form"
              confirmDisabled={Boolean(blocked)}
            />
          </>
        ) : null,
      ])}
    />
  )
}
