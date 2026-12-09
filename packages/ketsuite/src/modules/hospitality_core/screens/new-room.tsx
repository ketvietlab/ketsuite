import { RecordScreenFrame } from './page-frame.tsx'
import { Surface } from 'faifo-design'
import { hospitalityCatalogueCreateBack, hospitalityScopedHref } from './scoped-href.ts'
import {
  type BuildingRow,
  type FloorRow,
  type Frame,
  type PropertyRow,
  roomFeedback,
  roomForm,
  type RoomFormValues,
  type RoomTypeRow,
  stack,
  type TemplateResult,
  type Translator,
} from './shared.tsx'

export const newRoomScreen = (
  _: Translator,
  values: RoomFormValues,
  properties: PropertyRow[],
  roomTypes: RoomTypeRow[],
  buildings: BuildingRow[],
  floors: FloorRow[],
  locale: string,
  frame: Frame,
  errors: readonly string[] = [],
  currentUrl?: URL,
): TemplateResult => {
  const url = new URL(
    currentUrl?.href ?? frame.collectionUrl ?? '/admin/hospitality/rooms/new',
    'http://hospitality.local',
  )
  url.searchParams.set('lang', locale)
  const back = hospitalityCatalogueCreateBack(
    url,
    `/admin/hospitality/rooms?property=${encodeURIComponent(values.propertyId)}`,
  )
  return (
    <RecordScreenFrame
      translator={_}
      title={_('hospitality_core.room.create.title')}
      frame={frame}
      body={stack([
        <Surface
          title={_('hospitality_core.room.create.title')}
          description={_('hospitality_core.room.create.hint')}
          body={stack([
            roomFeedback(_, null, errors),
            roomForm(
              _,
              values,
              properties,
              roomTypes,
              buildings,
              floors,
              locale,
              hospitalityScopedHref(
                url,
                `/admin/hospitality/rooms/new?lang=${encodeURIComponent(locale)}&returnTo=${encodeURIComponent(back)}`,
              ),
              _('hospitality_core.room.action.create'),
              back,
              true,
              frame.collectionUrl,
            ),
          ])}
        />,
      ])}
    />
  )
}
