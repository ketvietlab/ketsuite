import { Inline, Text, Surface, Stack, RecordForm } from 'faifo-design'
import {
  badge,
  cleaningTaskColumns,
  type CleaningTaskRow,
  dataTable,
  DefinitionList,
  emptyState,
  type Frame,
  RecordScreen,
  housekeepingRoomFeedback,
  linkButton,
  type RoomRow,
  stack,
  statusTone,
  type TemplateResult,
  type Translator,
} from './shared.tsx'

export const housekeepingRoomDetailScreen = (
  _: Translator,
  room: RoomRow,
  tasks: CleaningTaskRow[],
  locale: string,
  timezone: string,
  frame: Frame,
  status?: string | null,
  errors: readonly string[] = [],
  workbench?: TemplateResult,
  backHref?: string,
  options: {
    canSetStatus?: boolean
    canAssign?: boolean
    actionHref?: string
    draft?: Record<string, string>
    guest?: { name: string | null; href?: string; move?: boolean }
  } = {},
): TemplateResult => {
  const action =
    options.actionHref ??
    `/admin/hospitality/housekeeping/rooms/${encodeURIComponent(room.id)}?lang=${encodeURIComponent(locale)}`
  const taskQueue = new URL(action, 'http://hospitality.local')
  taskQueue.pathname = '/admin/hospitality/housekeeping'
  for (const key of ['dialog', 'kind', 'status', 'returnTo']) taskQueue.searchParams.delete(key)
  taskQueue.searchParams.set('property', room.propertyId)
  taskQueue.searchParams.set('room', room.id)
  taskQueue.searchParams.set('record', 'hospitality.cleaningTask:new')
  const location = [room.building?.name ?? room.building?.code, room.floor?.name ?? room.floor?.code]
    .filter(Boolean)
    .join(' · ')
  const actions: TemplateResult[] = workbench
    ? [<Surface body={<Stack divided items={[workbench]} />} />]
    : []

  if (!workbench && options.canSetStatus && (room.status === 'available' || room.status === 'dirty'))
    actions.push(
      <Surface
        title={_('hospitality_core.housekeeping.rooms.section.service')}
        description={_('hospitality_core.housekeeping.rooms.section.serviceHint')}
        body={
          <RecordForm
            action={action}
            method="post"
            submitLabel={_('hospitality_core.housekeeping.rooms.action.takeOut')}
            unsavedPrompt={_('hospitality_core.roomOperations.unsaved')}
            initialDraft={Boolean(options.draft)}
            submitVariant="destructive"
            hidden={{ operation: 'set-status', expectedStatus: room.status, lang: locale }}
            fields={[
              {
                id: 'housekeeping-room-status',
                name: 'status',
                layout: 'inline',
                label: _('hospitality_core.housekeeping.rooms.field.targetStatus'),
                type: 'select',
                value: options.draft?.status ?? 'maintenance',
                required: true,
                options: ['maintenance', 'out_of_order'].map((value) => ({
                  value,
                  label: _(`hospitality_core.roomStatus.${value}`),
                })),
              },
              {
                id: 'housekeeping-room-note',
                name: 'note',
                layout: 'inline',
                label: _('hospitality_core.housekeeping.rooms.field.reason'),
                type: 'textarea',
                required: true,
                span: 'full',
                value: options.draft?.note,
              },
            ]}
          />
        }
      />,
    )

  if (!workbench && options.canSetStatus && (room.status === 'maintenance' || room.status === 'out_of_order'))
    actions.push(
      <Surface
        title={_('hospitality_core.housekeeping.rooms.section.release')}
        description={_('hospitality_core.housekeeping.rooms.section.releaseHint')}
        body={
          <RecordForm
            action={action}
            method="post"
            submitLabel={_('hospitality_core.housekeeping.rooms.action.release')}
            submitVariant="primary"
            hidden={{
              operation: 'set-status',
              expectedStatus: room.status,
              status: 'dirty',
              lang: locale,
            }}
            fields={[]}
          />
        }
      />,
    )

  return (
    <RecordScreen
      translator={_}
      title={_('hospitality_core.housekeeping.rooms.detail.title', { code: room.code })}
      frame={{ ...frame, chrome: null }}
      meta={
        <Inline
          wrap
          items={[
            badge(_(`hospitality_core.roomStatus.${room.status}`), statusTone(room.status), room.status),
            <Text variant="bodySm">{`${_('hospitality_core.col.capacity')}: ${room.capacity} · ${_('hospitality_core.housekeeping.rooms.metric.openTasks')}: ${tasks.filter((task) => task.state === 'todo' || task.state === 'in_progress').length}`}</Text>,
          ]}
        />
      }
      actions={linkButton({
        label: _('hospitality_core.housekeeping.rooms.action.back'),
        href:
          backHref ??
          `/admin/hospitality/housekeeping/rooms?property=${encodeURIComponent(room.propertyId)}&lang=${encodeURIComponent(locale)}`,
        variant: 'tertiary',
        icon: 'chevron-left',
      })}
      body={
        <Stack
          items={[
            housekeepingRoomFeedback(_, status, errors),
            <Surface
              title={_('hospitality_core.housekeeping.rooms.section.information')}
              description={_('hospitality_core.housekeeping.rooms.section.informationHint')}
              body={stack([
                <DefinitionList
                  title={room.name}
                  items={[
                    {
                      key: 'property',
                      term: _('hospitality_core.menu.properties'),
                      value: room.property?.name ?? room.property?.code ?? room.propertyId,
                    },
                    {
                      key: 'room-type',
                      term: _('hospitality_core.col.roomType'),
                      value: room.roomType?.name ?? room.roomType?.code ?? room.roomTypeId,
                    },
                    {
                      key: 'location',
                      term: _('hospitality_core.col.location'),
                      value: location || '—',
                    },
                    ...(options.guest
                      ? [
                          {
                            key: 'guest',
                            term: _('hospitality_core.reservation.field.guest'),
                            value: options.guest.name ?? _('hospitality_core.board.guestUnavailable'),
                          },
                        ]
                      : []),
                    {
                      key: 'note',
                      term: _('hospitality_core.housekeeping.field.notes'),
                      value: room.note || '—',
                    },
                  ]}
                />,
                options.guest?.href
                  ? linkButton({
                      label: _(
                        options.guest.move
                          ? 'hospitality_core.board.moveGuest'
                          : 'hospitality_core.housekeeping.rooms.action.openStay',
                      ),
                      href: options.guest.href,
                      variant: 'secondary',
                    })
                  : null,
              ])}
            />,
            <Surface
              title={_('hospitality_core.housekeeping.rooms.section.tasks')}
              description={_('hospitality_core.housekeeping.rooms.section.tasksHint')}
              body={stack([
                tasks.length
                  ? dataTable(_, {
                      columns: cleaningTaskColumns(_, locale, timezone),
                      rows: tasks,
                      id: (task) => task.id,
                      rowHref: (task) =>
                        `/admin/hospitality/housekeeping/tasks/${encodeURIComponent(task.id)}?lang=${encodeURIComponent(locale)}`,
                    })
                  : emptyState(
                      _('hospitality_core.housekeeping.rooms.empty.tasks'),
                      _('hospitality_core.housekeeping.rooms.empty.tasksHint'),
                    ),
                options.canAssign
                  ? linkButton({
                      label: _('hospitality_core.housekeeping.action.create'),
                      href: taskQueue.pathname + taskQueue.search,
                      variant: 'secondary',
                    })
                  : null,
              ])}
            />,
            ...actions,
          ]}
        />
      }
    />
  )
}
