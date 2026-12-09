import {
  AMENITY_SCOPES,
  CANCELLATION_POLICY_TYPES,
  CHARGE_TYPES,
  CLEANING_TASK_PRIORITIES,
  CLEANING_TASK_TYPES,
  MEAL_PLANS,
} from '../types.ts'
import type { Route, ServeContext } from '@ketvietlab/ketjs'
import { renderIsland, trustedMarkup } from '@ketvietlab/ketjs-view'
import type { HospitalityCollectionDefinition } from '../functions/collection-search.ts'
import type { HospitalityCollectionProps } from '../collections/view.tsx'
import { catalogueRecords } from '../records/config.ts'
import { recordModalCreateHref } from '../../../ui/record-islands.tsx'
import {
  collectionQueryFromUrl,
  hospitalityCollectionControls,
  hospitalityCollectionResults,
} from '../collections/view.tsx'
import { hospitalityCollections } from '../functions/collection-search.ts'
import { roomCatalogueDefinition } from '../functions/room-catalogue.ts'
import { hospitalityAdminPage as adminPage } from './hospitality-admin-page.tsx'
import { ActionGroup, LinkButton } from 'faifo-design'
import { ListScreenFrame } from './page-frame.tsx'

export type HospitalityCollectionPageDefinition = {
  namespace?: string
  collection?: HospitalityCollectionDefinition
  statePrefix?: string
  recordParam?: string
  recordPath?: string
  recordIdField?: string
  recordQuery?: Record<string, string>
  recordKind?: string
  roomCatalogue?: true
  cleaningQueue?: true
  id: string
  path: string
  fn: string
  title: string
  searchLabel?: string
  sorts?: {
    label: string
    choices: { id: string; field: string; direction: 'asc' | 'desc'; label: string }[]
  }
  create?: { fn: string; path: string; label?: string }
  headerLinks?: Array<{ fn: string; path: string; label: string }>
  columns: Array<{
    key: string
    field: string
    secondaryField?: string
    secondaryKind?: 'beds'
    label: string
    kind?: 'text' | 'money' | 'date' | 'number' | 'state'
    /** Raw enum value to a translated message key; DTO values remain unchanged. */
    values?: Record<string, string>
    sortable?: boolean
    hrefField?: string
    linkPermissions?: Record<string, string>
    /** A state's badge tone by its raw value. */
    tones?: Record<string, 'neutral' | 'info' | 'positive' | 'warning' | 'danger'>
    /** The message an empty cell shows, or one per value of another field of the row. */
    empty?: string | { field: string; values: Record<string, string> }
  }>
}
const code = { key: 'code', field: 'code', label: 'code', sortable: true } as const
const name = { key: 'name', field: 'name', label: 'name', sortable: true } as const
const state = (field = 'state') => ({ key: 'state', field, label: 'state', kind: 'state' as const })
const enumLabels = (values: readonly string[]) =>
  Object.fromEntries(values.map((value) => [value, `record.option.${value}`]))
export const collectionPages: readonly HospitalityCollectionPageDefinition[] = [
  {
    id: 'properties',
    path: '/admin/hospitality/properties',
    fn: 'searchProperties',
    title: 'screen.properties.title',
    create: {
      fn: 'saveProperty',
      path: '/admin/hospitality/properties/new',
      label: 'property.action.create',
    },
    columns: [
      name,
      code,
      { key: 'place', field: 'locality', label: 'location' },
      { key: 'missingContent', field: 'missingContentCount', label: 'missingContentCount', kind: 'number' },
      state('lifecycle'),
    ],
  },
  {
    id: 'rooms',
    path: '/admin/hospitality/rooms',
    fn: 'searchRooms',
    collection: roomCatalogueDefinition(hospitalityCollections.find((item) => item.name === 'searchRooms')!),
    roomCatalogue: true,
    statePrefix: 'collection.state',
    searchLabel: 'collection.roomSearchPlaceholder',
    title: 'screen.rooms.title',
    create: { fn: 'saveRoom', path: '/admin/hospitality/rooms/new' },
    columns: [
      { ...code, label: 'room', secondaryField: 'property.name' },
      {
        key: 'roomType',
        field: 'roomType.name',
        label: 'roomType',
        secondaryField: 'roomBeds',
        secondaryKind: 'beds',
      },
      { key: 'floor', field: 'building.name', secondaryField: 'floor.name', label: 'buildingFloor' },
      { key: 'capacity', field: 'capacity', label: 'capacity', kind: 'number', sortable: true },
      { ...state('active'), label: 'usageState', tones: { true: 'positive', false: 'neutral' } },
    ],
  },
  {
    id: 'room-types',
    path: '/admin/hospitality/room-types',
    fn: 'searchRoomTypes',
    title: 'screen.roomTypes.title',
    create: { fn: 'saveRoomType', path: '/admin/hospitality/room-types/new' },
    columns: [
      name,
      code,
      { key: 'capacity', field: 'defaultCapacity', label: 'capacity', kind: 'number', sortable: true },
      { key: 'rate', field: 'baseRate', label: 'amount', kind: 'money', sortable: true },
      { key: 'rooms', field: 'roomCount', label: 'roomCount', kind: 'number' },
      {
        key: 'photos',
        field: 'photoState',
        label: 'photos',
        kind: 'state',
        values: { missing: 'collection.photosMissing', sufficient: 'collection.photosSufficient' },
        tones: { missing: 'warning', sufficient: 'positive' },
      },
      state('active'),
    ],
  },
  {
    id: 'amenities',
    path: '/admin/hospitality/amenities',
    fn: 'searchAmenities',
    title: 'screen.amenities.title',
    create: { fn: 'saveAmenity', path: '/admin/hospitality/amenities?create=1' },
    columns: [
      name,
      code,
      { key: 'category', field: 'category.name', label: 'category' },
      { key: 'appliesTo', field: 'appliesTo', label: 'amenityRoomTypes' },
      { key: 'scope', field: 'scope', label: 'scope', values: enumLabels(AMENITY_SCOPES) },
      state('active'),
    ],
  },
  {
    id: 'policies',
    path: '/admin/hospitality/policies',
    fn: 'searchPolicies',
    title: 'screen.policies.title',
    create: { fn: 'saveCancellationPolicy', path: '/admin/hospitality/policies?create=1' },
    columns: [
      name,
      code,
      { key: 'type', field: 'type', label: 'type', values: enumLabels(CANCELLATION_POLICY_TYPES) },
      { key: 'freeHours', field: 'freeCancellationHours', label: 'freeHours', kind: 'number' },
      {
        key: 'feeRule',
        field: 'feeRule',
        label: 'feeRule',
        values: { template: 'policyFeeRule.template', percentage: 'policyFeeRule.percentage' },
      },
      { key: 'penalty', field: 'penaltyPercent', label: 'penalty', kind: 'number' },
      state('active'),
    ],
  },
  {
    id: 'rates',
    path: '/admin/hospitality/rate-plans',
    fn: 'searchRates',
    title: 'screen.ratePlans.title',
    create: { fn: 'saveRatePlan', path: '/admin/hospitality/rate-plans?create=1' },
    columns: [
      name,
      code,
      { key: 'roomType', field: 'roomType.name', label: 'roomType' },
      {
        key: 'rateType',
        field: 'rateType',
        label: 'rateType',
        values: enumLabels(['nightly', 'hourly', 'weekly', 'monthly']),
      },
      {
        key: 'mealPlan',
        field: 'mealPlan',
        label: 'mealPlan',
        values: Object.fromEntries(MEAL_PLANS.map((value) => [value, `mealPlan.${value}`])),
      },
      { key: 'policy', field: 'cancellationPolicy.name', label: 'cancellationPolicy' },
      { key: 'amount', field: 'amount', label: 'amount', kind: 'money', sortable: true },
      state('active'),
    ],
  },
  {
    id: 'housekeeping',
    path: '/admin/hospitality/housekeeping',
    fn: 'searchCleaningTasks',
    title: 'screen.cleaningTasks.title',
    cleaningQueue: true,
    searchLabel: 'housekeeping.queue.search',
    sorts: {
      label: 'housekeeping.queue.sort',
      choices: [
        { id: 'attention', field: 'attention', direction: 'asc', label: 'housekeeping.queue.attention' },
        { id: 'room', field: 'room', direction: 'asc', label: 'housekeeping.queue.room' },
      ],
    },
    create: {
      fn: 'saveCleaningTask',
      path: '/admin/hospitality/housekeeping?record=hospitality.cleaningTask:new',
    },
    columns: [
      code,
      { key: 'room', field: 'room.code', label: 'room' },
      { key: 'type', field: 'taskType', label: 'type', values: enumLabels(CLEANING_TASK_TYPES) },
      { key: 'priority', field: 'priority', label: 'priority', values: enumLabels(CLEANING_TASK_PRIORITIES) },
      {
        key: 'staff',
        field: 'assigneeName',
        label: 'assignee',
        empty: {
          field: 'assigneeState',
          values: {
            unassigned: 'housekeeping.queue.unassigned',
            unavailable: 'housekeeping.queue.unavailableStaff',
          },
        },
      },
      { key: 'deadline', field: 'dueAt', label: 'deadline', kind: 'date', sortable: true },
      state(),
    ],
  },
  {
    id: 'notices',
    path: '/admin/hospitality/stay-notices',
    fn: 'searchStayNotices',
    title: 'screen.stayNotices.title',
    columns: [
      { key: 'guest', field: 'guestName', secondaryField: 'stay.code', label: 'guest' },
      { key: 'room', field: 'room.code', label: 'roomOfStay' },
      { key: 'due', field: 'dueAt', label: 'due', kind: 'date', sortable: true },
      { key: 'document', field: 'documentLast4', label: 'document' },
      state(),
    ],
  },
  {
    id: 'services',
    path: '/admin/hospitality/services',
    fn: 'searchServices',
    title: 'screen.services.title',
    statePrefix: 'services.filter',
    searchLabel: 'services.search',
    recordParam: 'line',
    create: { fn: 'saveExtraLine', path: '/admin/hospitality/services?create=1' },
    columns: [
      {
        key: 'name',
        field: 'description',
        secondaryField: 'guestName',
        label: 'serviceGuest',
        sortable: true,
      },
      { key: 'room', field: 'roomCode', secondaryField: 'targetCode', label: 'room' },
      {
        key: 'recurrence',
        field: 'recurrence',
        label: 'recurrence',
        values: {
          once: 'record.option.once',
          per_unit: 'record.option.per_unit',
          per_night: 'extraRecurrence.per_night',
        },
      },
      {
        key: 'fulfillment',
        field: 'fulfillmentKind',
        label: 'fulfillment',
        values: {
          none: 'record.option.none',
          external_stock: 'record.option.external_stock',
        },
      },
      {
        key: 'qty',
        field: 'quantity',
        secondaryField: 'unitName',
        label: 'quantity',
        kind: 'number',
        sortable: true,
      },
      {
        key: 'charges',
        field: 'resultState',
        label: 'serviceResult',
        kind: 'state',
        values: {
          unposted: 'services.chargeState.unposted',
          voided: 'services.chargeState.voided',
          charged: 'services.chargeState.posted',
          inactive: 'services.filter.inactive',
          unprepared: 'services.filter.pending',
          draft: 'services.result.draft',
          failed: 'services.result.failed',
          pending: 'services.filter.uncertain',
          manual_action: 'services.filter.uncertain',
          consumed: 'services.filter.uncertain',
          posted: 'services.result.posted',
          returned: 'services.result.returned',
          cancelled: 'services.result.cancelled',
        },
        tones: {
          unprepared: 'warning',
          failed: 'warning',
          pending: 'warning',
          manual_action: 'danger',
          consumed: 'warning',
          posted: 'positive',
          charged: 'info',
          voided: 'warning',
          returned: 'neutral',
        },
      },
      {
        key: 'next',
        field: 'next',
        label: 'serviceNext',
        hrefField: 'nextHref',
        values: { folio: 'services.openFolio', prepare: 'services.prepare', stock: 'services.openStock' },
        linkPermissions: {
          folio: 'hospitality_core.getFolioWorkspace',
          prepare: 'fnb_hospitality.draftProductFulfillment',
          stock: 'fnb_hospitality.getProductFulfillmentRecord',
        },
      },
    ],
  },
]
const labels = [
  'results',
  'search',
  'filters',
  'property',
  'allProperties',
  'all',
  'state',
  'clear',
  'ascending',
  'descending',
  'loading',
  'retry',
  'error',
  'errorHint',
  'noResults',
  'rows',
  'selectAll',
  'selectRow',
  'actions',
  'denied',
  'deniedHint',
  'offline',
  'offlineHint',
  'empty',
  'emptyHint',
  'filteredHint',
  'partial',
  'partialTitle',
  'create',
  'pager',
  'first',
  'previous',
  'next',
  'last',
  'lost',
]

export async function renderHospitalityCollection(
  ctx: ServeContext,
  url: URL,
  req: Parameters<Route>[1],
  definition: HospitalityCollectionPageDefinition,
) {
  const collectionUrl = new URL(url)
  for (const key of ['record', 'recordDialog', 'tab']) collectionUrl.searchParams.delete(key)
  // A record kept on its parent's page (a property's buildings and floors) is not what the list creates or opens.
  const modal = catalogueRecords.find((item) => item.list === definition.id && !item.parentPage)
  const locale = ctx.localeOf(url, req)
  const translate = ctx.translate(locale)
  const namespace = definition.namespace ?? 'hospitality_core'
  const qualified = (key: string) => `${namespace}.${key}`
  const base = definition.collection ?? hospitalityCollections.find((item) => item.name === definition.fn)!
  const allowed = await ctx.allows(qualified(definition.fn), url, req)
  const canCreate = definition.create && (await ctx.allows(qualified(definition.create.fn), url, req))
  const createUrl = canCreate ? new URL(definition.create!.path, url) : null
  if (createUrl) {
    for (const [name, value] of url.searchParams)
      if (['company', 'companies', 'branch', 'branches', 'lang', 'property'].includes(name))
        createUrl.searchParams.append(name, value)
  }
  const create = createUrl
    ? definition.recordKind || modal
      ? recordModalCreateHref(collectionUrl, { kind: definition.recordKind ?? `hospitality.${modal!.kind}` })
      : createUrl.pathname + createUrl.search
    : null
  const headerLinks = (
    await Promise.all(
      (definition.headerLinks ?? []).map(async (link) => {
        if (!(await ctx.allows(qualified(link.fn), url, req))) return null
        const target = new URL(link.path, url)
        for (const [key, value] of url.searchParams)
          if (
            ['company', 'companies', 'branch', 'branches', 'lang', 'property', 'q', 'from', 'to'].includes(
              key,
            ) &&
            !target.searchParams.has(key)
          )
            target.searchParams.append(key, value)
        return <LinkButton href={target.pathname + target.search} label={translate(qualified(link.label))} />
      }),
    )
  ).filter((link) => link !== null)
  const selectedProperty = url.searchParams.get('property')
  if (
    definition.roomCatalogue &&
    selectedProperty &&
    (await ctx.allows('hospitality_core.getPropertyProfile', url, req))
  ) {
    const target = new URL(`/admin/hospitality/properties/${encodeURIComponent(selectedProperty)}`, url)
    for (const [key, value] of url.searchParams)
      if (['company', 'companies', 'branch', 'branches', 'lang'].includes(key))
        target.searchParams.append(key, value)
    target.searchParams.set('section', 'structure')
    target.searchParams.set('returnTo', collectionUrl.pathname + collectionUrl.search)
    headerLinks.push(
      <LinkButton
        href={target.pathname + target.search}
        label={translate('hospitality_core.collection.propertyStructure')}
      />,
    )
  }
  const properties =
    base.property && (await ctx.allows('hospitality_core.searchProperties', url, req))
      ? ((await ctx.call('hospitality_core.searchProperties', { state: 'all', pageSize: 100 }, url, req)) as {
          rows: Array<{ id: string; name: string }>
        })
      : { rows: [] }
  const statePrefix =
    definition.statePrefix ??
    (definition.id === 'rooms'
      ? 'roomStatus'
      : definition.id === 'housekeeping'
        ? 'cleaningState'
        : definition.id === 'notices'
          ? 'stayNotice.state'
          : 'collection.state')
  const states = base.states.map((id) => ({
    id,
    label: translate(id === 'all' ? 'hospitality_core.collection.all' : `${namespace}.${statePrefix}.${id}`),
  }))
  const linkValues = new Map<string, string[]>()
  for (const column of definition.columns)
    if (column.linkPermissions) {
      const allowed = await Promise.all(
        Object.entries(column.linkPermissions).map(async ([value, fn]) =>
          (await ctx.allows(fn, url, req)) ? value : null,
        ),
      )
      linkValues.set(
        column.key,
        allowed.filter((value): value is string => value !== null),
      )
    }
  const props: HospitalityCollectionProps = {
    key: `${definition.id}:${JSON.stringify(['company', 'companies', 'branch', 'branches'].map((key) => [key, url.searchParams.getAll(key)]))}:${locale}`,
    id: `hospitality-${definition.id}`,
    source: `/_ket/fn/${namespace}.${definition.fn}?${new URLSearchParams([...url.searchParams].filter(([name]) => ['company', 'companies', 'branch', 'branches', 'lang'].includes(name)))}`,
    path: collectionUrl.pathname + collectionUrl.search,
    recordParam: definition.recordParam,
    recordIdField: definition.recordIdField,
    recordQuery: definition.recordQuery,
    recordKind: definition.recordKind ?? (modal ? `hospitality.${modal.kind}` : undefined),
    recordPath: definition.recordPath ?? definition.path,
    createHref: create,
    roomCatalogue: definition.roomCatalogue,
    cleaningQueue: definition.cleaningQueue,
    defaultSort: base.defaultSort,
    defaultDirection: base.defaultDirection ?? 'asc',
    lang: locale,
    allowed,
    sorts: definition.sorts
      ? {
          label: translate(qualified(definition.sorts.label)),
          choices: definition.sorts.choices.map((choice) => ({
            ...choice,
            label: translate(qualified(choice.label)),
          })),
        }
      : undefined,
    columns: definition.columns.map(
      ({ values: _values, linkPermissions: _permissions, empty, ...column }) => ({
        ...column,
        ...(linkValues.has(column.key) ? { linkValues: linkValues.get(column.key) } : {}),
        ...(typeof empty === 'object' ? { emptyField: empty.field } : {}),
        label: translate(
          column.label.includes('.') ? column.label : `hospitality_core.collection.${column.label}`,
        ),
      }),
    ),
    states,
    properties: properties.rows.map((row) => ({ id: String(row.id), name: String(row.name) })),
    query: {
      q: '',
      state: 'all',
      sort: base.defaultSort,
      direction: 'asc',
      propertyId: null,
      roomTypeId: null,
      floorId: null,
      from: null,
      to: null,
      page: 1,
      pageSize: 25,
      ...(definition.roomCatalogue ? { roomCatalogue: true as const } : {}),
      ...(definition.cleaningQueue ? { assignee: null } : {}),
    },
    words: Object.fromEntries(labels.map((key) => [key, translate(`hospitality_core.collection.${key}`)])),
  }
  if (definition.searchLabel) props.words.searchPlaceholder = translate(qualified(definition.searchLabel))
  if (definition.cleaningQueue) {
    props.words.cleaningStaff = translate('hospitality_core.collection.assignee')
    props.words.cleaningUnassigned = translate('hospitality_core.housekeeping.queue.unassigned')
    props.words.unavailableSelection = translate('hospitality_core.collection.unavailableSelection')
  }
  if (definition.roomCatalogue) {
    for (const key of ['roomType', 'floor', 'chooseProperty', 'unavailableSelection'])
      props.words[key] = translate(`hospitality_core.collection.${key}`)
    for (const type of ['single', 'double', 'queen', 'king', 'sofa', 'bunk'])
      props.words[`bed.${type}`] = translate(`hospitality_core.record.option.${type}`)
  }
  if (definition.create?.label) props.words.create = translate(qualified(definition.create.label))
  if (modal) props.words.create = translate(`hospitality_core.${modal.title}.create`)
  if (namespace === 'hospitality_billing' && definition.id === 'billing-rules')
    for (const type of CHARGE_TYPES)
      props.words[`value.chargeType.${type}`] = translate(`${namespace}.chargeType.${type}`)
  for (const column of definition.columns) {
    for (const [value, key] of Object.entries(column.values ?? {}))
      props.words[`value.${column.field}.${value}`] = translate(qualified(key))
    if (typeof column.empty === 'string')
      props.words[`empty.${column.key}`] = translate(qualified(column.empty))
    else
      for (const [value, key] of Object.entries(column.empty?.values ?? {}))
        props.words[`empty.${column.key}.${value}`] = translate(qualified(key))
  }
  props.query = collectionQueryFromUrl(url, props)
  for (const state of states) props.words[`state.${state.id}`] = state.label
  props.words['state.true'] = translate(
    base.booleanState
      ? `${namespace}.${statePrefix}.${base.booleanState.true}`
      : 'hospitality_core.collection.state.active',
  )
  props.words['state.false'] = translate(
    base.booleanState
      ? `${namespace}.${statePrefix}.${base.booleanState.false}`
      : 'hospitality_core.collection.state.inactive',
  )
  const createButton = create ? (
    <LinkButton id={`${props.id}-create`} href={create} label={props.words.create} variant="primary" />
  ) : undefined
  return adminPage(ctx, url, req, {
    title: qualified(definition.title),
    body: (_, frame) => (
      <ListScreenFrame
        translator={_}
        title={translate(qualified(definition.title))}
        frame={{ ...frame, chrome: null }}
        controlsMode="islands"
        headerActions={
          headerLinks.length ? (
            <ActionGroup actions={[...headerLinks, ...(createButton ? [createButton] : [])]} />
          ) : (
            createButton
          )
        }
        controls={trustedMarkup(
          renderIsland('hospitality.collection-controls', hospitalityCollectionControls, props, {
            tag: 'div',
          }),
        )}
        body={trustedMarkup(
          renderIsland('hospitality.collection-results', hospitalityCollectionResults, props, { tag: 'div' }),
        )}
      />
    ),
  })
}
