import { randomUUID } from 'node:crypto'
import { hospitalityScopedHref } from './scoped-href.ts'
import { collectionQueryKeep, prepareCollectionTable } from '../../../ui/index.ts'
import { ListScreenFrame } from './page-frame.tsx'
import {
  buildingColumns,
  type BuildingRow,
  CardGrid,
  choices,
  dataTable,
  collectionTable,
  emptyState,
  floorColumns,
  type FloorRow,
  FormCluster,
  type Frame,
  linkButton,
  Metric,
  Notice,
  type PropertyRow,
  RecordForm,
  roomColumns,
  roomFeedback,
  type RoomRow,
  type RoomTypeRow,
  Section,
  setupAction,
  stack,
  type TemplateResult,
  type Translator,
} from './shared.tsx'

export const roomsScreen = (
  _: Translator,
  data: {
    rows: RoomRow[]
    properties: PropertyRow[]
    propertyId?: string
    roomTypes: RoomTypeRow[]
    buildings: BuildingRow[]
    floors: FloorRow[]
    sourceHref?: string
    draft?: Record<string, string>
    canSaveBuilding?: boolean
    canSaveFloor?: boolean
    canCreateRoom?: boolean
  },
  locale: string,
  frame: Frame,
  status?: string | null,
  errors: readonly string[] = [],
): TemplateResult => {
  const query = new URLSearchParams({ lang: locale })
  if (data.propertyId) query.set('property', data.propertyId)
  const source = new URL(data.sourceHref ?? '/admin/hospitality/rooms', 'http://hospitality.local')
  const scoped = (href: string) => hospitalityScopedHref(source, href)
  const action = scoped(`/admin/hospitality/rooms?${query.toString()}`)
  const parentVersion = String(data.properties.find((row) => row.id === data.propertyId)?.version ?? 0)
  const buildingDraft = data.draft?.operation === 'save-building' ? data.draft : undefined
  const floorDraft = data.draft?.operation === 'save-floor' ? data.draft : undefined
  const activeBuildings = data.buildings.filter((row) => row.active)
  const activeFloors = data.floors.filter((row) => row.active)
  const canCreateRoom = Boolean(data.propertyId && data.roomTypes.length && data.canCreateRoom !== false)
  const collection = prepareCollectionTable(
    _,
    frame,
    {
      columns: roomColumns(_),
      rows: data.rows,
      id: (row) => row.id,
      rowHref: (row) =>
        scoped(
          `/admin/hospitality/rooms?record=hospitality.room:${encodeURIComponent(row.id)}&${query.toString()}`,
        ),
    },
    {
      paginate: true,
      searchText: (row) =>
        `${row.code} ${row.name} ${row.roomType?.name ?? ''} ${row.building?.name ?? ''} ${row.floor?.name ?? ''} ${_(`hospitality_core.roomStatus.${row.status}`)}`,
    },
  )
  return (
    <ListScreenFrame
      translator={_}
      title={_('hospitality_core.screen.rooms.title')}
      frame={collection.frame}
      headerActions={
        canCreateRoom
          ? linkButton({
              label: _('hospitality_core.room.action.create'),
              href: scoped(`/admin/hospitality/rooms?record=hospitality.room:new&${query.toString()}`),
              variant: 'primary',
            })
          : undefined
      }
      controls={
        <RecordForm
          action="/admin/hospitality/rooms"
          method="get"
          layout="inline"
          fields={[
            {
              name: 'property',
              label: _('hospitality_core.room.field.property'),
              type: 'select',
              value: data.propertyId,
              options: choices(data.properties),
            },
          ]}
          hidden={{
            ...collectionQueryKeep(
              new URL(frame.collectionUrl ?? '/admin/hospitality/rooms', 'http://collection.local'),
              ['property'],
            ),
            lang: locale,
          }}
          submit={_('hospitality_core.action.apply')}
          submitVariant="secondary"
        />
      }
      body={stack([
        roomFeedback(_, status, errors),

        canCreateRoom ? null : (
          <Notice
            title={_('hospitality_core.room.empty.prerequisite')}
            message={_('hospitality_core.room.empty.prerequisiteHint')}
            tone="warning"
          />
        ),
        <CardGrid
          items={[
            {
              id: 'rooms',
              label: _('hospitality_core.metric.rooms'),
              value: data.rows.length,
              tone: 'neutral' as const,
            },
            {
              id: 'buildings',
              label: _('hospitality_core.property.metric.buildings'),
              value: activeBuildings.length,
              tone: 'neutral' as const,
            },
            {
              id: 'floors',
              label: _('hospitality_core.room.metric.floors'),
              value: activeFloors.length,
              tone: 'neutral' as const,
            },
            {
              id: 'available',
              label: _('hospitality_core.metric.available'),
              value: data.rows.filter((row) => row.status === 'available').length,
              // Rooms exist but none is ready: the desk has nothing to give out.
              tone:
                data.rows.length && !data.rows.some((row) => row.status === 'available')
                  ? ('warning' as const)
                  : ('neutral' as const),
            },
          ]}
          id={(item) => item.id}
          card={(item) => <Metric label={item.label} value={String(item.value)} tone={item.tone} />}
        />,
        ...(data.propertyId
          ? [
              <Section
                title={_('hospitality_core.room.section.locationSetup')}
                description={_('hospitality_core.room.section.locationSetupHint')}
                body={
                  <FormCluster
                    label={_('hospitality_core.room.section.locationSetup')}
                    forms={[
                      data.canSaveBuilding !== false ? (
                        <RecordForm
                          action={action}
                          hidden={{
                            id: buildingDraft?.id || randomUUID(),
                            requestKey: buildingDraft?.requestKey || randomUUID(),
                            expectedVersion: buildingDraft?.expectedVersion || '0',
                            expectedPropertyVersion: buildingDraft?.expectedPropertyVersion ?? parentVersion,
                            operation: 'save-building',
                            propertyId: data.propertyId,
                          }}
                          unsavedPrompt={_('hospitality_core.form.discardDraft')}
                          initialDraft={!!buildingDraft}
                          submit={_('hospitality_core.room.action.createBuilding')}
                          submitVariant="secondary"
                          fields={[
                            {
                              name: 'code',
                              value: buildingDraft?.code,
                              label: _('hospitality_core.room.field.buildingCode'),
                              required: true,
                            },
                            {
                              name: 'name',
                              value: buildingDraft?.name,
                              label: _('hospitality_core.room.field.buildingName'),
                              required: true,
                            },
                            {
                              name: 'sequence',
                              label: _('hospitality_core.room.field.sequence'),
                              type: 'number',
                              value: buildingDraft?.sequence ?? 10,
                              step: '1',
                            },
                          ]}
                        />
                      ) : null,
                      ...(activeBuildings.length && data.canSaveFloor !== false
                        ? [
                            <RecordForm
                              action={action}
                              hidden={{
                                id: floorDraft?.id || randomUUID(),
                                requestKey: floorDraft?.requestKey || randomUUID(),
                                expectedVersion: floorDraft?.expectedVersion || '0',
                                expectedPropertyVersion: floorDraft?.expectedPropertyVersion ?? parentVersion,
                                operation: 'save-floor',
                                propertyId: data.propertyId,
                              }}
                              unsavedPrompt={_('hospitality_core.form.discardDraft')}
                              initialDraft={!!floorDraft}
                              submit={_('hospitality_core.room.action.createFloor')}
                              submitVariant="secondary"
                              fields={[
                                {
                                  name: 'buildingId',
                                  value: floorDraft?.buildingId,
                                  label: _('hospitality_core.room.field.building'),
                                  type: 'select' as const,
                                  options: choices(activeBuildings),
                                  required: true,
                                },
                                {
                                  name: 'code',
                                  value: floorDraft?.code,
                                  label: _('hospitality_core.room.field.floorCode'),
                                  required: true,
                                },
                                {
                                  name: 'name',
                                  value: floorDraft?.name,
                                  label: _('hospitality_core.room.field.floorName'),
                                  required: true,
                                },
                                {
                                  name: 'sequence',
                                  label: _('hospitality_core.room.field.sequence'),
                                  type: 'number' as const,
                                  value: floorDraft?.sequence ?? 10,
                                  step: '1',
                                },
                              ]}
                            />,
                          ]
                        : []),
                    ]}
                  />
                }
              />,
              <Section
                title={_('hospitality_core.room.section.buildings')}
                description={_('hospitality_core.room.section.buildingsHint')}
                body={
                  data.buildings.length
                    ? dataTable(_, {
                        columns: buildingColumns(_),
                        rows: data.buildings,
                        id: (row) => row.id,
                        rowHref: (row) =>
                          scoped(
                            `/admin/hospitality/properties/${encodeURIComponent(row.propertyId)}?section=structure&record=hospitality.building:${encodeURIComponent(row.id)}&${query.toString()}`,
                          ),
                      })
                    : emptyState(
                        _('hospitality_core.room.empty.buildings'),
                        _('hospitality_core.room.empty.buildingsHint'),
                      )
                }
              />,
              <Section
                title={_('hospitality_core.room.section.floors')}
                description={_('hospitality_core.room.section.floorsHint')}
                body={
                  data.floors.length
                    ? dataTable(_, {
                        columns: floorColumns(_),
                        rows: data.floors,
                        id: (row) => row.id,
                        rowHref: (row) =>
                          scoped(
                            `/admin/hospitality/properties/${encodeURIComponent(row.propertyId)}?section=structure&record=hospitality.floor:${encodeURIComponent(row.id)}&${query.toString()}`,
                          ),
                      })
                    : emptyState(
                        _('hospitality_core.room.empty.floors'),
                        _('hospitality_core.room.empty.floorsHint'),
                      )
                }
              />,
            ]
          : []),
        <Section
          title={_('hospitality_core.room.section.rooms')}
          description={_('hospitality_core.room.section.roomsHint')}
          body={
            collection.table.rows.length
              ? collectionTable(_, collection.table)
              : emptyState(
                  _('hospitality_core.screen.rooms.empty'),
                  _('hospitality_core.screen.rooms.emptyHint'),
                  {
                    actions: setupAction(
                      _('hospitality_core.room.action.create'),
                      '/admin/hospitality/rooms/new',
                    ),
                  },
                )
          }
        />,
      ])}
    />
  )
}
