import { RecordScreenFrame } from './page-frame.tsx'
import { Surface } from 'faifo-design'
import { hospitalityCatalogueCreateBack, hospitalityScopedHref } from './scoped-href.ts'
import {
  type Frame,
  type PolicyRow,
  type PropertyRow,
  roomTypeFeedback,
  roomTypeForm,
  type RoomTypeFormValues,
  stack,
  type TemplateResult,
  type Translator,
} from './shared.tsx'

export const newRoomTypeScreen = (
  _: Translator,
  values: RoomTypeFormValues,
  properties: PropertyRow[],
  policies: PolicyRow[],
  locale: string,
  frame: Frame,
  errors: readonly string[] = [],
  currentUrl?: URL,
): TemplateResult => {
  const url = new URL(
    currentUrl?.href ?? frame.collectionUrl ?? '/admin/hospitality/room-types/new',
    'http://hospitality.local',
  )
  url.searchParams.set('lang', locale)
  const back = hospitalityCatalogueCreateBack(
    url,
    `/admin/hospitality/room-types?property=${encodeURIComponent(values.propertyId)}`,
  )
  return (
    <RecordScreenFrame
      translator={_}
      title={_('hospitality_core.roomType.create.title')}
      frame={frame}
      body={stack([
        <Surface
          title={_('hospitality_core.roomType.create.title')}
          description={_('hospitality_core.roomType.create.hint')}
          body={stack([
            roomTypeFeedback(_, null, errors),
            roomTypeForm(
              _,
              values,
              properties,
              policies,
              locale,
              hospitalityScopedHref(
                url,
                `/admin/hospitality/room-types/new?lang=${encodeURIComponent(locale)}&returnTo=${encodeURIComponent(back)}`,
              ),
              _('hospitality_core.roomType.action.create'),
              back,
              true,
              true,
              frame.collectionUrl,
            ),
          ])}
        />,
      ])}
    />
  )
}
