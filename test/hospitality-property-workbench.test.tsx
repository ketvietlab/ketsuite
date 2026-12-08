import { propertyFormRefusal } from '../packages/ketsuite/src/modules/hospitality_core/screens/property-form-refusal.ts'
import {
  propertyFormValues,
  propertySaveInput,
} from '../packages/ketsuite/src/modules/hospitality_core/screens/request-shared.tsx'
import { messages as backendMessages } from '../packages/ketsuite/src/modules/backend/messages.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Readable } from 'node:stream'
import type { IncomingMessage } from 'node:http'
import type { Route, ServeContext, Translator } from '@ketvietlab/ketjs'
import { renderToString } from '@ketvietlab/ketjs-view'
import { messages } from '../packages/ketsuite/src/modules/hospitality_core/messages.ts'
import { newPropertyScreen } from '../packages/ketsuite/src/modules/hospitality_core/screens/new-property.tsx'
import { newRoomScreen } from '../packages/ketsuite/src/modules/hospitality_core/screens/new-room.tsx'
import { newRoomTypeScreen } from '../packages/ketsuite/src/modules/hospitality_core/screens/new-room-type.tsx'
import { propertyWorkbenchScreen } from '../packages/ketsuite/src/modules/hospitality_core/screens/property-workbench.tsx'
import type { PropertyDetail } from '../packages/ketsuite/src/modules/hospitality_core/screens/shared.tsx'
import { propertyForm } from '../packages/ketsuite/src/modules/hospitality_core/screens/shared.tsx'
import { hospitalityCatalogueCreateBack } from '../packages/ketsuite/src/modules/hospitality_core/screens/scoped-href.ts'
import { hospitalityRequestPropertiesNew } from '../packages/ketsuite/src/modules/hospitality_core/screens/properties-new-request.tsx'
import { propertyFees } from '../packages/ketsuite/src/modules/hospitality_core/screens/property-fees.tsx'
import { propertyReadiness } from '../packages/ketsuite/src/modules/hospitality_core/screens/property-readiness.tsx'
import { catalogueRecords } from '../packages/ketsuite/src/modules/hospitality_core/records/config.ts'
import { catalogueDefinition } from '../packages/ketsuite/src/modules/hospitality_core/records/catalogue-modal.tsx'

const translate = ((key: string) =>
  messages.en[key.replace('hospitality_core.', '')] ??
  backendMessages.en[key.replace('backend.', '')] ??
  key) as Translator
translate.locale = 'en'
translate.has = () => true
translate.resolves = () => true
const property: PropertyDetail = {
  id: 'hotel',
  companyId: 'company',
  branchId: 'assigned-branch',
  code: 'HOTEL',
  name: 'Synthetic property',
  accommodationType: 'hotel',
  timezone: 'Asia/Ho_Chi_Minh',
  defaultCheckIn: '14:00',
  defaultCheckOut: '12:00',
  enforceTimes: true,
  starRating: 4,
  childrenStayFree: true,
  street1: 'Synthetic address',
  active: true,
  lifecycle: 'setup',
}
const data = {
  buildings: [],
  floors: [],
  charges: [],
  locales: [],
  roomTypes: [],
  imageCount: 0,
  primaryImage: false,
  missingContent: [],
  timezoneLocked: true,
  branch: { id: 'assigned-branch', code: 'ASSIGNED', name: 'Assigned branch', active: true },
  history: [{ action: 'saveProperty', occurredAt: '2026-10-29T00:00:00Z', actorName: 'Recorded operator' }],
}
const readiness = { types: 0, rooms: 0, rates: 0, staying: 0, upcoming: 0 }
const semanticHtml = (html: string) => html.replace(/<!--[\s\S]*?-->/g, '')
const page = (html: string) => {
  const start = html.search(/data-ui="(?:record|form)-page"/)
  assert.ok(start >= 0, 'The routed renderer must own a record or form page')
  return semanticHtml(html.slice(start, html.lastIndexOf('</main>')))
}
const workbench = (section = 'information', capabilities: Record<string, boolean> = {}) =>
  page(
    renderToString(
      propertyWorkbenchScreen(
        translate,
        property,
        [],
        [],
        data,
        readiness,
        new URL(
          `http://hospitality.local/admin/hospitality/properties/hotel?company=company&section=${section}&lang=en`,
        ),
        { locale: 'en' },
        capabilities,
      ),
    ),
  )

const feeEditor = (creating: boolean, active = false, chargeType = 'parking') => {
  const config = catalogueRecords.find((record) => record.kind === 'fee')!
  const definition = catalogueDefinition(config)
  const context: Parameters<NonNullable<typeof definition.body>>[0] = {
    kind: 'hospitality.fee',
    id: creating ? 'new' : 'fee',
    creating,
    tab: '',
    t: translate,
    fieldError: () => null,
    draft: (_name, fallback = '') => fallback,
    draftChecked: (_name, _value, fallback = false) => fallback,
    state: (_name, fallback = '') => fallback,
    outcome: () => null,
    busy: false,
    dialog: null,
    href: () => '',
    data: {
      canSave: true,
      locale: 'en',
      commandKey: 'key',
      choices: {},
      record: creating ? {} : { active, chargeType, amount: '50000' },
    },
  }
  return semanticHtml(renderToString(<>{definition.body!(context)}</>))
}

test('the actual property fee editor offers only the five published-fee types and keeps extra beds in Services', () => {
  const html = feeEditor(true)
  const select = html.match(/<select\b[^>]*name="chargeType"[^>]*>[\s\S]*?<\/select>/)![0]
  assert.doesNotMatch(select, /value="extra_bed"/, 'Extra beds belong in Services')
  assert.equal((select.match(/<option\b/g) ?? []).length, 5)
})

test('the actual fee editor exposes publish state, defaults new fees on and retains an inactive record', () => {
  for (const creating of [true, false]) {
    const html = feeEditor(creating)
    const active = html.match(/<input\b[^>]*name="active"[^>]*>/)?.[0]
    assert.ok(active, 'Fee editor must expose publish state')
    assert.equal(/\bchecked/.test(active), creating)
  }
})

test('missing property content gives a completion action without claiming that the content is ready', () => {
  const missing = semanticHtml(
    renderToString(
      propertyReadiness(
        translate,
        property,
        { ...data, missingContent: [{ code: 'description_vi' }] },
        readiness,
      ),
    ),
  )
  assert.ok(
    !missing.includes(String(messages.en['propertyWorkbench.contentReadyHint'])),
    'Missing content must not claim it is ready',
  )
  assert.ok(missing.includes(String(messages.en['propertyWorkbench.contentMissingHint'])))
  const complete = semanticHtml(renderToString(propertyReadiness(translate, property, data, readiness)))
  assert.ok(complete.includes(String(messages.en['propertyWorkbench.contentReadyHint'])))
})

test('readonly property profile retains its actual facts without writable controls or draft commands', () => {
  const html = workbench()
  for (const fact of ['Synthetic property', 'Synthetic address', 'Asia/Ho_Chi_Minh', '14:00', '12:00'])
    assert.ok(html.includes(fact), fact)
  const controls = html.match(/<(?:input|select|textarea)\b[^>]*>/g) ?? []
  const businessControls = controls.filter((control) => !/type="hidden"/.test(control))
  assert.ok(businessControls.length >= 20)
  for (const control of businessControls) assert.match(control, /\bdisabled(?:=|\s|>)/)
  assert.doesNotMatch(html, /<form\b|type="submit"|data-unsaved-prompt|data-initial-draft/)
  assert.match(html, /Read only/)
  assert.match(html, /<option value="assigned-branch" selected[^>]*>ASSIGNED · Assigned branch/)
})

test('a retained branch outside the available choices stays selected without changing to the central default', () => {
  for (const editable of [true, false]) {
    const html = semanticHtml(
      renderToString(propertyForm(translate, property, [], [], 'en', '/save', 'Save', '/back', editable)),
    )
    assert.match(html, /<option value="assigned-branch" selected[^>]*>Current branch/)
  }
})

test('property workspaces own a working Surface and a separate recorded-history Surface', () => {
  for (const section of ['information', 'structure', 'fees', 'content']) {
    const html = workbench(section, { saveProperty: true })
    assert.equal((html.match(/<h1\b/g) ?? []).length, 1, section)
    assert.equal(
      (html.match(/data-ui="surface"/g) ?? []).length,
      3,
      `${section}: workspace, history and overview each own a Surface`,
    )
    assert.ok(html.indexOf('data-ui="surface"') < html.indexOf('data-ui="tabbed-view"'), section)
    assert.match(html, /Recorded operator/)
    assert.match(html, /7:00/)
  }
  const editable = workbench('information', { saveProperty: true })
  assert.match(editable, /data-unsaved-prompt/)
  assert.match(editable, /data-divided="true"/)
  assert.match(editable, /name="code"[^>]*readOnly/i)
  assert.match(editable, /name="timezone"[^>]*disabled/i)
  assert.match(editable, /type="submit"/)
})

test('published fees expose descriptions, basis, inclusion and state with exact company-currency amounts', () => {
  const rows = [
    {
      id: 'fee',
      name: 'Published fee',
      description: 'Public description',
      chargeType: 'internet',
      basis: 'per_room',
      included: true,
      active: false,
      amount: '9007199254740993.25',
    },
  ]
  const html = renderToString(propertyFees(translate, rows, 'en', 'USD'))
  const consumer = page(
    renderToString(
      propertyWorkbenchScreen(
        translate,
        property,
        [],
        [],
        { ...data, charges: rows, currency: 'USD' },
        readiness,
        new URL('http://hospitality.local/admin/hospitality/properties/hotel?section=fees&lang=en'),
        { locale: 'en' },
        {},
      ),
    ),
  )
  for (const text of [
    'Public description',
    'Internet',
    'Per room',
    'Included in room price',
    'Inactive',
    '9,007,199,254,740,993.25',
  ])
    assert.ok(html.includes(text), text)
  for (const text of ['Public description', 'Inactive', '9,007,199,254,740,993.25'])
    assert.ok(consumer.includes(text), `Property workspace must expose ${text}`)
  assert.match(html, /data-currency="USD"/)
  assert.match(html, /aria-label="Fees"/)
  assert.doesNotMatch(html, /<form\b|record=hospitality\.fee/)
  const missing = renderToString(propertyFees(translate, rows, 'en', null))
  assert.match(missing, /Currency unavailable/)
  assert.doesNotMatch(missing, /data-currency="VND"/)
})

test('property creation keeps refusal feedback, attempted facts and draft identity inside its working Surface', () => {
  const html = page(
    renderToString(
      newPropertyScreen(
        translate,
        { ...property, expectedVersion: 0, requestKey: 'retry-key', name: 'Retained attempt' },
        [],
        [],
        'en',
        { locale: 'en' },
        new URL('http://hospitality.local/admin/hospitality/properties/new?company=company'),
        ['name'],
      ),
    ),
  )
  assert.equal((html.match(/data-ui="surface"/g) ?? []).length, 1)
  assert.ok(html.indexOf('data-ui="surface"') < html.indexOf('<form'))
  assert.match(html, /Retained attempt/)
  assert.match(html, /name="requestKey"[^>]*value="retry-key"/)
  assert.match(html, /data-initial-draft="true"/)
})

test('native room and room-type create forms retain their draft in a working Surface', () => {
  const query = '?company=current&lang=en&q=Retained&property=hotel&page=2'
  const room = page(
    renderToString(
      newRoomScreen(
        translate,
        {
          id: 'room',
          propertyId: 'hotel',
          roomTypeId: 'type',
          code: '101',
          name: 'Retained room',
          capacity: 2,
          requestKey: 'room-key',
        },
        [],
        [],
        [],
        [],
        'en',
        {},
        [],
        new URL('http://hospitality.local/admin/hospitality/rooms/new' + query),
      ),
    ),
  )
  const type = page(
    renderToString(
      newRoomTypeScreen(
        translate,
        {
          id: 'type',
          propertyId: 'hotel',
          code: 'TYPE',
          name: 'Retained type',
          defaultCapacity: 2,
          maxAdults: 2,
          maxChildren: 0,
          maxInfants: 0,
          maxExtraBeds: 0,
          sharedBathroom: false,
          baseRate: '100',
          published: true,
          requestKey: 'type-key',
        },
        [],
        [],
        'en',
        {},
        [],
        new URL('http://hospitality.local/admin/hospitality/room-types/new' + query),
      ),
    ),
  )
  for (const html of [room, type]) {
    assert.equal((html.match(/data-ui="surface"/g) ?? []).length, 1)
    assert.ok(html.indexOf('data-ui="surface"') < html.indexOf('<form'))
    assert.match(html, /Retained/)
    assert.match(html, /data-initial-draft="true"/)
    const action = html.match(/<form\b[^>]*action="([^"]*)"/)![1]!.replaceAll('&amp;', '&')
    const destination = new URL(action, 'http://hospitality.local')
    const back = new URL(destination.searchParams.get('returnTo')!, destination)
    for (const [name, value] of new URLSearchParams(query)) assert.equal(back.searchParams.get(name), value)
    assert.equal(back.searchParams.getAll('property').length, 1)
  }
})

test('native property creation retains collection filters and rewrites tenant scope on return', () => {
  const current = new URL(
    'http://hospitality.local/admin/hospitality/properties/new?company=current&branch=admitted&lang=en&q=DEMO&state=setup&sort=code&direction=desc&page=2',
  )
  const back = new URL(hospitalityCatalogueCreateBack(current, '/admin/hospitality/properties'), current)
  for (const key of ['q', 'state', 'sort', 'direction', 'page', 'company', 'branch', 'lang'])
    assert.equal(back.searchParams.get(key), current.searchParams.get(key), key)
  const html = page(
    renderToString(
      newPropertyScreen(translate, { ...property, requestKey: 'retry' }, [], [], 'en', {}, current),
    ),
  )
  const action = html.match(/<form\b[^>]*action="([^"]*)"/)![1]!.replaceAll('&amp;', '&')
  assert.equal(new URL(action, current).searchParams.get('returnTo'), back.pathname + back.search)
  current.searchParams.set(
    'returnTo',
    '/admin/hospitality/properties?q=Retained&company=forged&branch=forged&lang=vi',
  )
  const scoped = new URL(hospitalityCatalogueCreateBack(current, '/admin/hospitality/properties'), current)
  assert.equal(scoped.searchParams.get('q'), 'Retained')
  for (const key of ['company', 'branch', 'lang'])
    assert.equal(scoped.searchParams.get(key), current.searchParams.get(key))
  current.searchParams.set('returnTo', 'https://other.invalid/admin/hospitality/properties')
  assert.equal(
    new URL(hospitalityCatalogueCreateBack(current, '/admin/hospitality/properties'), current).origin,
    current.origin,
  )
})

test('a successful native property create carries the safe collection query and new row through its redirect', async () => {
  const url = new URL(
    'http://hospitality.local/admin/hospitality/properties/new?company=current&branch=admitted&lang=en&returnTo=' +
      encodeURIComponent('/admin/hospitality/properties?q=DEMO&state=setup&company=forged&lang=vi'),
  )
  const ctx = {
    allows: async () => true,
    localeOf: () => 'en',
    translate: () => translate,
    scopeOf: async () => ({ company: 'current' }),
    call: async (name: string) => (name === 'hospitality_core.saveProperty' ? { ok: true } : []),
  } as unknown as ServeContext
  const route = (hospitalityRequestPropertiesNew as (ctx: ServeContext) => Route)(ctx)
  const request = Object.assign(
    Readable.from([
      Buffer.from(
        new URLSearchParams({
          id: 'created-hotel',
          code: 'DEMO2',
          name: 'Created hotel',
          street1: '123 Synthetic street',
          accommodationType: 'hotel',
          requestKey: 'create-key',
          expectedVersion: '0',
        }).toString(),
      ),
    ]),
    { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' } },
  ) as IncomingMessage
  const response = await route(url, request, {})
  assert.equal(response.status, 303)
  const location = new URL(response.headers!.location, url)
  assert.ok(location.searchParams.get('returnTo'), 'Create redirect must retain the collection query')
  assert.equal(location.pathname, '/admin/hospitality/properties/created-hotel')
  const back = new URL(location.searchParams.get('returnTo')!, url)
  assert.equal(back.pathname, '/admin/hospitality/properties')
  assert.equal(back.searchParams.get('q'), 'DEMO')
  assert.equal(back.searchParams.get('state'), 'setup')
  for (const key of ['company', 'branch', 'lang'])
    assert.equal(back.searchParams.get(key), url.searchParams.get(key))
  assert.equal(back.hash, '#row=created-hotel')
})

test('property groups share one native save with public fields, relation pickers and canonical address dependencies', () => {
  const html = semanticHtml(
    renderToString(
      propertyForm(
        translate,
        {
          ...property,
          reservationEmail: 'saved@example.test',
          reservationPhone: '+84 1',
          divisionId: 'ward',
        },
        [],
        [],
        'en',
        '/admin/hospitality/properties/hotel?company=company',
        'Save',
        '/admin/hospitality/properties',
        true,
        {
          installed: true,
          provinceId: 'province',
          divisions: [
            { id: 'province', officialName: 'Synthetic province' },
            { id: 'ward', officialName: 'Synthetic ward' },
          ],
        },
      ),
    ),
  )
  assert.equal((html.match(/<form\b/g) ?? []).length, 1)
  assert.equal((html.match(/type="submit"/g) ?? []).length, 1)
  assert.match(html, /General information/)
  assert.match(html, /Address and contact/)
  assert.match(html, /Stay settings/)
  assert.match(html, /saved@example.test/)
  assert.match(html, /name="reservationPhone"/)
  assert.match(html, /data-ui="relation-select"/)
  assert.doesNotMatch(html, /data-ui="surface"/)
})

test('an old direct fee link retains a legacy extra-bed type rather than selecting parking implicitly', () => {
  const html = feeEditor(false, true, 'extra_bed')
  assert.match(html, /<option value="extra_bed"[^>]*selected/)
})

test('native profile refusal marks its field, keeps raw controls and excludes presentation state from commands', () => {
  const raw = {
    name: '',
    code: 'HOTEL',
    accommodationType: 'hotel',
    street1: '  Kept exactly  ',
    reservationEmail: 'bad@example.test',
  }
  const values = {
    ...property,
    requestKey: 'retained-key',
    raw: {} as Record<string, string>,
    fieldErrors: {} as Record<string, string>,
  }
  const shape = propertyFormRefusal(translate, raw, values)
  assert.equal(shape.refused, true)
  assert.ok(values.fieldErrors.name)
  assert.equal(values.raw.street1, raw.street1)
  const html = semanticHtml(
    renderToString(propertyForm(translate, values, [], [], 'en', '/save', 'Save', '/back')),
  )
  assert.match(html.match(/<input\b[^>]*name="name"[^>]*>/)![0], /aria-invalid="true"/)
  assert.match(html, /Kept exactly/)
  assert.match(html, /data-initial-draft="true"/)
  assert.doesNotMatch(
    JSON.stringify(propertySaveInput(values)),
    /fieldErrors|raw|retained-key.*name.*is required/,
  )
  propertyFormRefusal(translate, raw, values, [
    { field: 'divisionId', messageKey: 'hospitality_core.validation.property_division_required' },
  ])
  assert.match(values.fieldErrors.divisionId!, /Choose a province/)
  const refusedRelation = semanticHtml(
    renderToString(propertyForm(translate, values, [], [], 'en', '/save', 'Save', '/back')),
  )
  assert.match(refusedRelation, /id="property-hotel-divisionId-error"/)
  assert.match(refusedRelation, /aria-describedby="property-hotel-divisionId-error"/)
})

test('legacy native address omission preserves the scoped saved address; explicit blank and new missing addresses still refuse', () => {
  const raw = { code: 'HOTEL', name: 'Hotel', accommodationType: 'hotel' }
  const values = propertyFormValues(property.id, raw, property)
  assert.equal(propertyFormRefusal(translate, raw, values).refused, false)
  assert.equal((propertySaveInput(values, property) as Record<string, unknown>).street1, property.street1)
  assert.equal(
    Object.hasOwn(values.raw!, 'street1'),
    false,
    'A stored fallback does not forge a posted value',
  )
  const blank = { ...raw, street1: '   ' },
    cleared = propertyFormValues(property.id, blank, property)
  assert.equal(propertyFormRefusal(translate, blank, cleared).refused, true)
  assert.equal(cleared.raw!.street1, '   ')
  const fresh = propertyFormValues('new', raw)
  assert.equal(propertyFormRefusal(translate, raw, fresh).refused, true)
})

test('a newly locked timezone shows the saved fact while retaining a visible refusal, never the old editable draft', () => {
  const html = semanticHtml(
    renderToString(
      propertyForm(
        translate,
        {
          ...property,
          timezoneLocked: true,
          raw: { timezone: 'UTC' },
          fieldErrors: { timezone: 'Timezone is locked after a reservation' },
        },
        [],
        [],
        'en',
        '/save',
        'Save',
        '/back',
      ),
    ),
  )
  const timezone = html.match(/<select\b[^>]*name="timezone"[^>]*>[\s\S]*?<\/select>/)![0]
  assert.match(timezone, /disabled/)
  assert.match(timezone, /<option value="Asia\/Ho_Chi_Minh" selected/)
  assert.doesNotMatch(timezone, /<option value="UTC" selected/)
  assert.match(html, /Timezone is locked after a reservation/)
})
