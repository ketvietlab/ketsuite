import { text } from '@ketvietlab/ketjs'
import { randomUUID } from 'node:crypto'
import type { Route, ServeContext } from '@ketvietlab/ketjs'
import type { CatalogueRecord } from '../records/config.ts'
import { HOSPITALITY_RECORD_LABELS } from '../records/config.ts'
import { messages } from '../messages.ts'
import { hospitalityRecordBack, hospitalityScopedHref } from './scoped-href.ts'
import { readHospitalityQueueNeighbor } from '../functions/queue-neighbor.ts'

/** Shared scoped projection for catalogue modals and durable record pages. */
export async function loadCatalogueRecordContext(
  ctx: ServeContext,
  url: URL,
  req: Parameters<Route>[1],
  definition: CatalogueRecord,
  id: string,
) {
  const creating = id === 'new',
    locale = ctx.localeOf(url, req) === 'en' ? 'en' : 'vi'
  const readAllowed = await ctx.allows(`hospitality_core.${definition.read}`, url, req)
  const canSave = await ctx.allows(`hospitality_core.${definition.save}`, url, req)
  if ((!creating && !readAllowed) || (creating && !canSave)) return text('Forbidden', { status: 403 })
  const value = creating
    ? { record: Object.fromEntries(definition.fields.map((field) => [field.name, field.default ?? ''])) }
    : ((await ctx.call(`hospitality_core.${definition.read}`, { id }, url, req)) as {
        record: Record<string, unknown> | null
      })
  if (!value.record) return text('Not found', { status: 404 })
  if (creating && definition.kind === 'notice') return text('Not found', { status: 404 })
  if (creating) {
    value.record.id = randomUUID()
    // New policies use the agreed templates. Legacy policies without a feeRule
    // still render the percentage fallback from the catalogue definition.
    if (definition.kind === 'policy') value.record.feeRule = 'template'
    if (definition.kind === 'cleaningTask')
      value.record.dueAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString()
  }
  if (creating && url.searchParams.get('property')) value.record.propertyId = url.searchParams.get('property')
  if (creating && definition.kind === 'room' && value.record.propertyId) {
    const lookup = async (
      name: 'lookupRoomTypes' | 'lookupBuildings' | 'lookupFloors',
      id: string | null,
    ) => {
      const key = `hospitality_core.${name}`
      if (!id || !(await ctx.allows(key, url, req))) return null
      const rows = (await ctx.call(
        key,
        { propertyId: value.record!.propertyId, id, limit: 1 },
        url,
        req,
      )) as Array<Record<string, unknown>>
      return rows.find((row) => row.id === id) ?? null
    }
    const type = await lookup('lookupRoomTypes', url.searchParams.get('roomType'))
    if (type) value.record.roomTypeId = type.id
    const floor = await lookup('lookupFloors', url.searchParams.get('floor'))
    const building = await lookup(
      'lookupBuildings',
      String(floor?.buildingId ?? url.searchParams.get('building') ?? '') || null,
    )
    if (building) {
      value.record.buildingId = building.id
      if (floor && floor.buildingId === building.id) value.record.floorId = floor.id
    }
  }
  if (creating && definition.kind === 'cleaningTask' && url.searchParams.get('room')) {
    const { record: room } = (await ctx.call(
      'hospitality_core.getRoomRecord',
      { id: url.searchParams.get('room') },
      url,
      req,
    )) as { record: Record<string, unknown> | null }
    if (!room || room.propertyId !== value.record.propertyId) return text('Not found', { status: 404 })
    value.record.roomId = room.id
    value.record.room = { id: room.id, code: room.code, name: room.name }
    value.record.taskType = room.status === 'occupied' ? 'daily_clean' : 'checkout_clean'
  }
  if (creating && definition.kind === 'floor' && url.searchParams.get('building'))
    value.record.buildingId = url.searchParams.get('building')
  if (creating && definition.kind === 'locale' && url.searchParams.get('locale'))
    value.record.locale = url.searchParams.get('locale')
  if (creating && definition.kind === 'locale' && url.searchParams.get('roomType')) {
    const result = (await ctx.call(
      'hospitality_core.getRoomTypeRecord',
      { id: url.searchParams.get('roomType') },
      url,
      req,
    )) as { record: Record<string, unknown> | null }
    if (!result.record || result.record.propertyId !== value.record.propertyId)
      return text('Not found', { status: 404 })
    value.record.roomTypeId = result.record.id
    value.record.title = result.record.publicName ?? result.record.name ?? ''
    if (value.record.locale === 'vi') value.record.description = result.record.description ?? ''
  }
  if (creating && definition.kind === 'service' && url.searchParams.get('target'))
    value.record.target = url.searchParams.get('target')
  const parentValue =
    value.record.propertyId && (await ctx.allows('hospitality_core.getCataloguePropertyContext', url, req))
      ? ((await ctx.call(
          'hospitality_core.getCataloguePropertyContext',
          { id: value.record.propertyId },
          url,
          req,
        )) as {
          property: { version?: number; name?: string; publicName?: string; description?: string } | null
        })
      : null
  const parent = parentValue?.property
  if (creating && definition.kind === 'locale' && parent && !value.record.roomTypeId) {
    value.record.title = parent.publicName ?? parent.name ?? ''
    if (value.record.locale === 'vi') value.record.description = parent.description ?? ''
  }
  const canLifecycle =
    !!definition.lifecycle && (await ctx.allows(`hospitality_core.${definition.lifecycle}`, url, req))
  const choices: Record<string, Array<Record<string, unknown>>> = {}
  const lookups = [...new Set(definition.fields.flatMap((field) => (field.lookup ? [field.lookup] : [])))]
  const functions = {
    policies: 'lookupPolicies',
    amenities: 'lookupRoomAmenities',
    properties: 'lookupProperties',
    roomTypes: 'lookupRoomTypes',
    buildings: 'lookupBuildings',
    floors: 'lookupFloors',
    categories: 'lookupAmenityCategories',
    rooms: 'lookupRooms',
    staff: 'lookupCleaningStaff',
    serviceTargets: 'lookupServiceTargets',
    serviceProducts: 'lookupServiceProducts',
  }
  for (const lookup of lookups) {
    const key = `hospitality_core.${functions[lookup]}`
    if (!(await ctx.allows(key, url, req))) {
      choices[lookup] =
        lookup === 'amenities' && Array.isArray(value.record.amenityOptions)
          ? (value.record.amenityOptions as Array<Record<string, unknown>>)
          : lookup === 'roomTypes' &&
              definition.kind === 'amenity' &&
              Array.isArray(value.record.roomTypeOptions)
            ? (value.record.roomTypeOptions as Array<Record<string, unknown>>)
            : []
      continue
    }
    const args = {
      propertyId:
        lookup === 'properties' || (lookup === 'roomTypes' && definition.kind === 'amenity')
          ? null
          : value.record.propertyId || url.searchParams.get('property') || null,
      ...(lookup === 'roomTypes' && definition.kind === 'amenity' ? { allProperties: true } : {}),
      limit: 20,
      ...(lookup === 'floors' && value.record.buildingId ? { buildingId: value.record.buildingId } : {}),
    }
    const response = (await ctx.call(key, args, url, req)) as
      | { rows?: Array<Record<string, unknown>> }
      | Array<Record<string, unknown>>
    choices[lookup] = Array.isArray(response) ? response : (response.rows ?? [])
    if (lookup === 'amenities' && Array.isArray(value.record.amenityOptions)) {
      for (const option of value.record.amenityOptions as Array<Record<string, unknown>>)
        if (!choices[lookup]!.some((item) => item.id === option.id)) choices[lookup]!.push(option)
    }
    if (
      lookup === 'roomTypes' &&
      definition.kind === 'amenity' &&
      Array.isArray(value.record.roomTypeOptions)
    )
      for (const option of value.record.roomTypeOptions as Array<Record<string, unknown>>)
        if (!choices[lookup]!.some((item) => item.id === option.id)) choices[lookup]!.push(option)
    const field = definition.fields.find((field) => field.lookup === lookup)!
    const selectedValues = field.multiple
      ? ((value.record[field.name] as string[]) ?? [])
      : [value.record[field.name]]
    for (const selected of selectedValues)
      if (selected && !choices[lookup]!.some((option) => option.id === selected)) {
        const current = (await ctx.call(key, { ...args, id: selected, limit: 1 }, url, req)) as Array<
          Record<string, unknown>
        >
        choices[lookup]!.push(...current)
      }
  }
  const canConfirm =
    definition.kind === 'notice' &&
    value.record.state === 'submitted' &&
    (await ctx.allows('hospitality_core.confirmStayNotice', url, req))
  const canRefresh =
    definition.kind === 'notice' &&
    value.record.state === 'attention' &&
    (await ctx.allows('hospitality_core.requestStayNoticeRefresh', url, req))
  const canStart =
    definition.kind === 'cleaningTask' && (await ctx.allows('hospitality_core.startCleaningTask', url, req))
  const canComplete =
    definition.kind === 'cleaningTask' &&
    (await ctx.allows('hospitality_core.completeCleaningTask', url, req))
  const identity = definition.kind === 'cleaningTask' ? await ctx.requestIdentityOf(url, req) : null
  const ownTask = canSave || identity?.userId === value.record.assigneeId
  const translated = Object.fromEntries(
    Object.entries(messages[locale]).map(([key, value]) => [`hospitality_core.${key}`, value]),
  )
  const related: { content?: string; operations?: string } = {}
  if (!creating && value.record.propertyId && ['room', 'roomType'].includes(definition.kind)) {
    const recordHref = hospitalityScopedHref(url, `${definition.collection}/${encodeURIComponent(id)}`)
    if (
      definition.kind === 'room' &&
      value.record.active !== false &&
      (await ctx.allows('hospitality_core.getHousekeepingRoom', url, req)) &&
      (await ctx.allows('hospitality_core.listCleaningTasks', url, req))
    )
      related.operations = hospitalityScopedHref(
        url,
        `/admin/hospitality/housekeeping/rooms/${encodeURIComponent(id)}?returnTo=${encodeURIComponent(recordHref)}`,
      )
    if (
      definition.kind === 'roomType' &&
      (await ctx.allows('hospitality_core.getPropertyProfile', url, req)) &&
      (await ctx.allows('hospitality_core.getPropertyWorkbench', url, req)) &&
      (await ctx.allows('hospitality_core.propertyReadiness', url, req))
    )
      related.content = hospitalityScopedHref(
        url,
        `/admin/hospitality/properties/${encodeURIComponent(String(value.record.propertyId))}?section=content&roomType=${encodeURIComponent(id)}&returnTo=${encodeURIComponent(recordHref)}`,
      )
  }
  return {
    envelope: {
      data: {
        record: value.record,
        related,
        queue:
          !creating && (definition.kind === 'notice' || definition.kind === 'cleaningTask')
            ? await readHospitalityQueueNeighbor(ctx, url, req, definition.kind, id)
            : null,
        backHref: hospitalityRecordBack(
          url.pathname + url.search,
          hospitalityScopedHref(
            url,
            // A property-owned record (building, floor, charge, locale) has no list of its own;
            // it goes back to its property's page.
            definition.parentPage && value.record.propertyId
              ? `${definition.collection}/${encodeURIComponent(String(value.record.propertyId))}`
              : `${definition.collection}${value.record.propertyId ? `?property=${encodeURIComponent(String(value.record.propertyId))}` : ''}`,
          ),
        ),
        choices,
        canSave:
          canSave &&
          value.record.locked !== true &&
          (definition.kind !== 'notice' || value.record.state === 'ready'),
        canOpenFolio:
          definition.kind === 'service' &&
          !creating &&
          (await ctx.allows('hospitality_core.getFolioWorkspace', url, req)),
        canLifecycle,
        canConfirm,
        canRefresh,
        now: new Date().toISOString(),
        propertyVersion: parent?.version ?? 0,
        propertyLocked: !!definition.parentPage && !!url.searchParams.get('property'),
        canStart: canStart && ownTask,
        canComplete: canComplete && ownTask,
        locale,
        commandKey: randomUUID(),
      },
      messages: { ...translated, ...HOSPITALITY_RECORD_LABELS[locale] },
    },
  }
}
