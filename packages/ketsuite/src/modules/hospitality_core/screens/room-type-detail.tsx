import { Inline, Text, Surface } from 'faifo-design'
import { RecordScreen } from '../../../ui/index.ts'
import { hospitalityRecordBack, hospitalityScopedHref } from './scoped-href.ts'
import {
  badge,
  DefinitionList,
  formatMoney,
  type Frame,
  linkButton,
  type PolicyRow,
  type PropertyRow,
  type RoomTypeDetail,
  roomTypeFeedback,
  roomTypeForm,
  type RoomTypeFormValues,
  stack,
  type TemplateResult,
  type Translator,
} from './shared.tsx'

export const roomTypeDetailScreen = (
  _: Translator,
  roomType: RoomTypeDetail,
  properties: PropertyRow[],
  policies: PolicyRow[],
  locale: string,
  frame: Frame,
  status?: string | null,
  errors: readonly string[] = [],
  attempted?: RoomTypeFormValues,
  canSave = false,
): TemplateResult => {
  const query = `lang=${encodeURIComponent(locale)}`
  const current = new URL(frame.collectionUrl ?? '/admin/hospitality/room-types', 'http://hospitality.local')
  const scoped = (href: string) => hospitalityScopedHref(current, href)
  const back = hospitalityRecordBack(
    current.href,
    `/admin/hospitality/room-types?property=${encodeURIComponent(roomType.propertyId)}&${query}`,
  )
  const values = attempted ?? roomType
  const propertyName = roomType.property?.name ?? roomType.property?.code ?? roomType.propertyId
  return (
    <RecordScreen
      translator={_}
      title={roomType.name}
      frame={{ ...frame, chrome: null }}
      meta={
        <Inline
          wrap
          items={[
            <Text variant="bodySm">{`${roomType.code} · ${propertyName}`}</Text>,
            badge(
              _(roomType.published ? 'hospitality_core.value.published' : 'hospitality_core.value.draft'),
              roomType.published ? 'positive' : 'neutral',
            ),
            badge(
              _(roomType.active ? 'hospitality_core.value.active' : 'hospitality_core.value.inactive'),
              roomType.active ? 'positive' : 'neutral',
            ),
          ]}
        />
      }
      actions={linkButton({
        label: _('hospitality_core.roomType.action.back'),
        href: back,
        variant: 'tertiary',
        icon: 'chevron-left',
      })}
      body={stack([
        roomTypeFeedback(_, status, errors),
        <Surface
          title={_('hospitality_core.roomType.section.information')}
          description={_('hospitality_core.roomType.section.informationHint')}
          body={
            <DefinitionList
              title={roomType.publicName || roomType.name}
              items={[
                {
                  key: 'rooms',
                  term: _('hospitality_core.metric.rooms'),
                  value: String(roomType.rooms?.length ?? 0),
                },
                {
                  key: 'rates',
                  term: _('hospitality_core.menu.ratePlans'),
                  value: String(roomType.ratePlans?.length ?? 0),
                },
                {
                  key: 'beds',
                  term: _('hospitality_core.roomType.metric.beds'),
                  value: String(
                    (roomType.beds ?? []).reduce((sum, bed) => sum + Number(bed.quantity ?? 0), 0),
                  ),
                },
                {
                  key: 'property',
                  term: _('hospitality_core.roomType.field.property'),
                  value: propertyName,
                },
                {
                  key: 'capacity',
                  term: _('hospitality_core.roomType.field.defaultCapacity'),
                  value: _('hospitality_core.roomType.value.capacity', {
                    default: roomType.defaultCapacity,
                    adults: roomType.maxAdults,
                    children: roomType.maxChildren,
                  }),
                },
                {
                  key: 'rate',
                  term: _('hospitality_core.roomType.field.baseRate'),
                  value: formatMoney(_, roomType.baseRate),
                },
                {
                  key: 'policy',
                  term: _('hospitality_core.roomType.field.cancellationPolicy'),
                  value:
                    roomType.cancellationPolicy?.name ??
                    roomType.cancellationPolicy?.code ??
                    _('hospitality_core.roomType.value.inheritPolicy'),
                },
              ]}
            />
          }
        />,
        <Surface
          title={_('hospitality_core.roomType.section.settings')}
          description={_('hospitality_core.roomType.section.settingsHint')}
          body={roomTypeForm(
            _,
            values,
            properties,
            policies,
            locale,
            `/admin/hospitality/room-types/${encodeURIComponent(roomType.id)}?${query}`,
            _('hospitality_core.roomType.action.save'),
            back,
            false,
            canSave,
            frame.collectionUrl,
          )}
        />,
        <Surface
          title={_('hospitality_core.roomType.section.next')}
          description={_('hospitality_core.roomType.section.nextHint')}
          body={stack(
            [
              linkButton({
                label: _('hospitality_core.menu.rooms'),
                href: scoped(
                  `/admin/hospitality/rooms?property=${encodeURIComponent(roomType.propertyId)}&${query}`,
                ),
                variant: 'secondary',
              }),
              linkButton({
                label: _('hospitality_core.menu.ratePlans'),
                href: scoped(
                  `/admin/hospitality/rate-plans?property=${encodeURIComponent(roomType.propertyId)}&${query}`,
                ),
                variant: 'secondary',
              }),
              linkButton({
                label: _('hospitality_core.menu.inventory'),
                href: scoped(
                  `/admin/hospitality/inventory?property=${encodeURIComponent(roomType.propertyId)}&roomType=${encodeURIComponent(roomType.id)}&${query}`,
                ),
                variant: 'secondary',
              }),
              linkButton({
                label: _('hospitality_core.menu.content'),
                href: scoped(
                  `/admin/hospitality/content?property=${encodeURIComponent(roomType.propertyId)}&target=room_type%3A${encodeURIComponent(roomType.id)}&${query}`,
                ),
                variant: 'secondary',
              }),
            ],
            'compact',
          )}
        />,
      ])}
    />
  )
}
