import { and, asc, desc, eq, from, ilike, inArray, isNull, likeLiteral, not, or } from '@ketvietlab/ketjs'
import type { Ctx, Expr, Row } from '@ketvietlab/ketjs'
import { auditActorNames } from './audit-actors.ts'
import { propertyReadScope } from './property-read-scope.ts'
import { foldLookupText } from './lookup-text.ts'
import { foldedChoices } from './catalogue-lookups.ts'
import { CLEANING_TASK_TYPES } from '../types.ts'
import { messages } from '../messages.ts'

export const CLEANING_WORKLIST_LIMIT = 2000
const RELATED_LIMIT = 1000
const unfinished = ['todo', 'in_progress']
export const normalizeCleaningAssignee = (value: unknown): string | null =>
  typeof value === 'string' &&
  (value === 'unassigned' || (value.startsWith('user:') && value.length > 5 && value.length <= 200))
    ? value
    : null
export const cleaningAssigneeCondition = (ctx: Ctx, value: string): Expr => {
  const T = ctx.table('hospitality_core.CleaningTask')
  return value === 'unassigned' ? isNull(T.assigneeId!) : eq(T.assigneeId!, value.slice(5))
}
const taskScope = async (ctx: Ctx, propertyId: string | null) => {
  const T = ctx.table('hospitality_core.CleaningTask')
  return from(T).where(
    eq(T.companyId!, ctx.scope.company),
    await propertyReadScope(ctx, T.propertyId!, propertyId),
  )
}
async function assignedStaff(ctx: Ctx, propertyId: string | null) {
  const T = ctx.table('hospitality_core.CleaningTask')
  const groups = await ctx.db.group(
    (await taskScope(ctx, propertyId))
      .groupBy({ col: T.assigneeId! })
      .orderGroupsBy({ by: 'key', dir: 'asc' })
      .limit(RELATED_LIMIT + 1),
  )
  const ids = groups
    .slice(0, RELATED_LIMIT)
    .map((group) => group.key[0])
    .filter((id): id is string => typeof id === 'string' && !!id)
  const U = ctx.manifest.models['user.User'] ? ctx.table('user.User') : null
  const users =
    U && ids.length
      ? await ctx.db.all(
          from(U).select(U.id, U.name!).where(inArray(U.id, ids)).orderBy(asc(U.id)).limit(RELATED_LIMIT),
        )
      : []
  return {
    users,
    unassigned: groups.some((group) => group.key[0] == null),
    partial: groups.length > RELATED_LIMIT,
  }
}

export async function cleaningQueueFilters(ctx: Ctx, propertyId: string | null) {
  const staff = await assignedStaff(ctx, propertyId)
  return {
    propertyId,
    roomTypes: [],
    floors: [],
    assignees: [
      ...(staff.unassigned ? [{ id: 'unassigned', name: '', active: true }] : []),
      ...staff.users.map((user) => ({ id: `user:${user.id}`, name: String(user.name), active: true })),
    ],
    partial: staff.partial,
  }
}

export async function cleaningSearchCondition(ctx: Ctx, search: string, propertyId: string | null) {
  const T = ctx.table('hospitality_core.CleaningTask'),
    R = ctx.table('hospitality_core.Room')
  const rooms = await foldedChoices(
    ctx,
    from(R)
      .select(R.id, R.propertyId, R.code, R.name)
      .where(eq(R.companyId!, ctx.scope.company), await propertyReadScope(ctx, R.propertyId!, propertyId)),
    R,
    search,
    RELATED_LIMIT + 1,
  )
  const staff = await assignedStaff(ctx, propertyId),
    needle = foldLookupText(search),
    pattern = `%${likeLiteral(search)}%`
  const matchedRooms = new Map<string, string[]>()
  for (const room of rooms.slice(0, RELATED_LIMIT))
    if ([room.code, room.name].some((value) => foldLookupText(value).includes(needle))) {
      const ids = matchedRooms.get(String(room.propertyId)) ?? []
      ids.push(String(room.id))
      matchedRooms.set(String(room.propertyId), ids)
    }
  const people = staff.users
    .filter((user) => foldLookupText(user.name).includes(needle))
    .map((user) => user.id)
  const types = CLEANING_TASK_TYPES.filter((type) =>
    [
      type,
      ...(['vi', 'en'] as const).flatMap((locale) => [
        messages[locale][`record.option.${type}`],
        messages[locale][`cleaningType.${type}`],
      ]),
    ].some((value) => value && foldLookupText(value).includes(needle)),
  )
  return {
    condition: or(
      ilike(T.code, pattern, true),
      ilike(T.notes!, pattern, true),
      inArray(T.assigneeId!, people),
      inArray(T.taskType!, types),
      ...Array.from(matchedRooms, ([property, ids]) =>
        and(eq(T.propertyId!, property), inArray(T.roomId!, ids)),
      ),
    ),
    partial: rooms.length > RELATED_LIMIT || staff.partial,
  }
}

/** Bound reference metadata, favor unfinished work, and load only one page of complete task rows. */
export async function prepareCleaningWorklist(
  ctx: Ctx,
  base: ReturnType<typeof from>,
  query: { sort: string; direction: 'asc' | 'desc' },
) {
  const T = ctx.table('hospitality_core.CleaningTask'),
    R = ctx.table('hospitality_core.Room')
  const metadata = base.select(
    T.id,
    T.propertyId!,
    T.roomId!,
    T.state!,
    T.taskType!,
    T.priority!,
    T.requestedAt!,
  )
  const active = await ctx.db.all(
    metadata
      .where(inArray(T.state!, unfinished))
      .orderBy(asc(T.requestedAt!), asc(T.id))
      .limit(CLEANING_WORKLIST_LIMIT + 1),
  )
  const roomLeft = Math.max(0, CLEANING_WORKLIST_LIMIT - active.length)
  const closed =
    active.length <= CLEANING_WORKLIST_LIMIT
      ? await ctx.db.all(
          metadata
            .where(not(inArray(T.state!, unfinished)))
            .orderBy(desc(T.requestedAt!), desc(T.id))
            .limit(roomLeft + 1),
        )
      : []
  const rows = [...active.slice(0, CLEANING_WORKLIST_LIMIT), ...closed.slice(0, roomLeft)]
  const partial = active.length > CLEANING_WORKLIST_LIMIT || closed.length > roomLeft
  let orderedIds: string[] | undefined
  if (query.sort === 'attention' || query.sort === 'room') {
    const ids = [...new Set(rows.map((row) => row.roomId))]
    const rooms = ids.length
      ? await ctx.db.all(
          from(R)
            .select(R.id, R.propertyId!, R.code)
            .where(eq(R.companyId!, ctx.scope.company), inArray(R.id, ids))
            .limit(CLEANING_WORKLIST_LIMIT),
        )
      : []
    const byRoom = new Map(rooms.map((room) => [room.id, room]))
    const roomCode = (task: Row) => {
      const room = byRoom.get(task.roomId)
      return room && room.propertyId === task.propertyId ? String(room.code) : null
    }
    const compare = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' }).compare
    const rank = (row: Row) =>
      !unfinished.includes(String(row.state))
        ? 3
        : row.taskType === 'checkout_clean'
          ? 0
          : row.state === 'in_progress'
            ? 1
            : 2
    rows.sort((a, b) => {
      if (query.sort === 'attention' && rank(a) !== rank(b)) return rank(a) - rank(b)
      const first = roomCode(a),
        second = roomCode(b)
      return (
        (first == null ? (second == null ? 0 : 1) : second == null ? -1 : compare(first, second)) ||
        String(a.requestedAt).localeCompare(String(b.requestedAt)) ||
        String(a.id).localeCompare(String(b.id))
      )
    })
    if (query.direction === 'desc') rows.reverse()
    orderedIds = rows.map((row) => String(row.id))
  }
  return {
    condition: inArray(
      T.id,
      rows.map((row) => row.id),
    ),
    states: {},
    partial,
    orderedIds,
  }
}

export async function cleaningQueueRows(ctx: Ctx, rows: Row[]) {
  const R = ctx.table('hospitality_core.Room'),
    ids = [...new Set(rows.map((row) => row.roomId))]
  const rooms = ids.length
    ? await ctx.db.all(
        from(R)
          .select(R.id, R.propertyId!, R.code, R.name)
          .where(eq(R.companyId!, ctx.scope.company), inArray(R.id, ids))
          .limit(100),
      )
    : []
  const byRoom = new Map(rooms.map((room) => [room.id, room])),
    names = await auditActorNames(
      ctx,
      rows.map((row) => ({ actorId: row.assigneeId })),
    )
  return rows.map((row) => {
    const room = byRoom.get(row.roomId)
    return {
      ...row,
      room:
        room && room.propertyId === row.propertyId
          ? { ...(row.room ?? {}), id: room.id, code: room.code, name: room.name }
          : null,
      assigneeName: names.get(row.assigneeId) ?? null,
      assigneeState: row.assigneeId ? (names.has(row.assigneeId) ? 'assigned' : 'unavailable') : 'unassigned',
    }
  })
}
