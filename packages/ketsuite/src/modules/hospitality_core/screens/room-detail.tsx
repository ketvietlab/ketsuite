import { Inline, Text, ConfirmDialog, Surface } from 'faifo-design'
import { RecordScreen } from '../../../ui/index.ts'
import { ConfirmForm } from '../../../ui/confirm-form.tsx'
import { randomUUID } from 'node:crypto'
import { hospitalityRecordBack, hospitalityScopedHref } from './scoped-href.ts'
import {
  badge,
  type BuildingRow,
  DefinitionList,
  type FloorRow,
  type Frame,
  linkButton,
  type PropertyRow,
  type RoomDetail,
  roomFeedback,
  roomForm,
  type RoomFormValues,
  type RoomTypeRow,
  stack,
  statusTone,
  type TemplateResult,
  type Translator,
} from './shared.tsx'

export const roomDetailScreen = (
  _: Translator,
  room: RoomDetail,
  values: RoomFormValues,
  properties: PropertyRow[],
  roomTypes: RoomTypeRow[],
  buildings: BuildingRow[],
  floors: FloorRow[],
  locale: string,
  frame: Frame,
  status?: string | null,
  errors: readonly string[] = [],
  capabilities = { save: false, archive: false, housekeeping: false },
): TemplateResult => {
  const query = `lang=${encodeURIComponent(locale)}`
  const current = new URL(frame.collectionUrl ?? '/admin/hospitality/rooms', 'http://hospitality.local')
  const back = hospitalityRecordBack(
    current.href,
    `/admin/hospitality/rooms?property=${encodeURIComponent(room.propertyId)}&${query}`,
  )
  const propertyName = room.property?.name ?? room.property?.code ?? room.propertyId
  const location = [room.building?.name ?? room.building?.code, room.floor?.name ?? room.floor?.code]
    .filter(Boolean)
    .join(' · ')
  const decision = room.active ? 'archive' : 'restore'
  const actionLabel = _(`hospitality_core.room.action.${decision}`)
  const self = new URL(current)
  self.pathname = `/admin/hospitality/rooms/${encodeURIComponent(room.id)}`
  self.searchParams.delete('confirm')
  const closeHref = self.pathname + self.search
  self.searchParams.set('confirm', decision)
  const confirmationHref = self.pathname + self.search
  const blocked = room.active && (room.status === 'occupied' || !!room.currentStay?.id)
  return (
    <RecordScreen
      translator={_}
      title={room.name}
      frame={{ ...frame, chrome: null }}
      meta={
        <Inline
          wrap
          items={[
            <Text variant="bodySm">{`${room.code} · ${propertyName}`}</Text>,
            badge(_(`hospitality_core.roomStatus.${room.status}`), statusTone(room.status), room.status),
            badge(
              _(room.active ? 'hospitality_core.value.active' : 'hospitality_core.value.inactive'),
              room.active ? 'positive' : 'neutral',
            ),
          ]}
        />
      }
      actions={linkButton({
        label: _('hospitality_core.room.action.back'),
        href: back,
        variant: 'tertiary',
        icon: 'chevron-left',
      })}
      body={stack([
        roomFeedback(_, status, errors),
        <Surface
          title={_('hospitality_core.room.section.information')}
          description={_('hospitality_core.room.section.informationHint')}
          body={
            <DefinitionList
              title={room.name}
              items={[
                { key: 'capacity', term: _('hospitality_core.col.capacity'), value: String(room.capacity) },
                { key: 'property', term: _('hospitality_core.room.field.property'), value: propertyName },
                {
                  key: 'type',
                  term: _('hospitality_core.room.field.roomType'),
                  value: room.roomType?.name ?? room.roomType?.code ?? room.roomTypeId,
                },
                {
                  key: 'location',
                  term: _('hospitality_core.col.location'),
                  value: location || _('hospitality_core.room.value.unassignedLocation'),
                },
                {
                  key: 'status',
                  term: _('hospitality_core.col.status'),
                  value: _(`hospitality_core.roomStatus.${room.status}`),
                },
              ]}
            />
          }
        />,
        <Surface
          title={_('hospitality_core.room.section.settings')}
          description={_('hospitality_core.room.section.settingsHint')}
          body={roomForm(
            _,
            values,
            properties,
            roomTypes,
            buildings,
            floors,
            locale,
            `/admin/hospitality/rooms/${encodeURIComponent(room.id)}?${query}`,
            _('hospitality_core.room.action.save'),
            back,
            capabilities.save,
            frame.collectionUrl,
          )}
        />,
        <Surface
          title={_('hospitality_core.room.section.lifecycle')}
          description={_('hospitality_core.room.section.lifecycleHint')}
          body={stack([
            capabilities.housekeeping
              ? linkButton({
                  label: _('hospitality_core.room.action.openHousekeeping'),
                  href: hospitalityScopedHref(
                    current,
                    `/admin/hospitality/housekeeping/rooms/${encodeURIComponent(room.id)}?${query}`,
                  ),
                  variant: 'secondary',
                })
              : null,
            capabilities.archive
              ? linkButton({
                  label: actionLabel,
                  href: confirmationHref,
                  variant: room.active ? 'destructive' : 'secondary',
                })
              : null,
          ])}
        />,
        capabilities.archive && current.searchParams.get('confirm') === decision ? (
          <>
            <ConfirmForm
              id="room-lifecycle-form"
              action={hospitalityScopedHref(
                current,
                `/admin/hospitality/rooms/${encodeURIComponent(room.id)}/archive`,
              )}
              fields={{
                action: decision,
                expectedVersion: String(room.version ?? 0),
                requestKey: randomUUID(),
              }}
            />
            <ConfirmDialog
              id="room-lifecycle-confirm"
              title={actionLabel}
              message={_(
                blocked
                  ? 'hospitality_core.room.archive.blocked'
                  : room.active
                    ? 'hospitality_core.room.archive.confirm'
                    : 'hospitality_core.room.restore.confirm',
              )}
              closeHref={closeHref}
              closeLabel={_('hospitality_core.action.cancel')}
              confirmLabel={actionLabel}
              confirmForm="room-lifecycle-form"
              confirmDisabled={blocked}
            />
          </>
        ) : null,
      ])}
    />
  )
}
