import assert from 'node:assert/strict'
import { test } from 'node:test'
import { callFn, compose, defineModule, migrateOne, sqliteAdapter } from '@ketvietlab/ketjs'
import type { Adapter } from '@ketvietlab/ketjs'
import { address, company, hospitalityCore, partner, product, storage, uom } from '@ketvietlab/ketsuite'
import backend from '@ketvietlab/ketsuite/backend'
import {
  collectionSearchFunction,
  hospitalityCollections,
  projectHospitalityCollectionRow,
  stayRowProjection,
} from '../packages/ketsuite/src/modules/hospitality_core/functions/collection-search.ts'

const modules = [address, partner, company, storage, backend, uom, product, hospitalityCore]
const manifest = compose(modules, { headless: true, companies: true })

// The reservation book and the in-house list have their own reads and rows (hospitality-reservation-book.test.ts,
// hospitality-stay-book.test.ts); the front desk's stay rows share this projection.
test('Hospitality list DTOs do not expose related contact details, credentials, or internal stay notes', () => {
  const definition = stayRowProjection
  const projected = projectHospitalityCollectionRow(
    {
      id: 'stay',
      code: 'S-001',
      departureNotes: 'private note',
      departedBy: 'internal-user',
      partner: {
        id: 'guest',
        name: 'Synthetic Guest',
        phone: 'not-for-list',
        email: 'private@example.invalid',
        passwordHash: 'not-a-real-hash',
      },
      roomType: { id: 'room-type', name: 'Deluxe' },
    },
    definition,
  )
  assert.equal(projected.id, 'stay')
  assert.equal(projected.departureNotes, undefined)
  assert.equal(projected.departedBy, undefined)
  assert.deepEqual(projected.partner, { id: 'guest', name: 'Synthetic Guest' })
  assert.deepEqual(projected.roomType, { id: 'room-type', name: 'Deluxe' })
})
const scope = { company: 'hotel-company', branches: null }
type Page = {
  query: Record<string, unknown>
  total: number
  page: number
  pages: number
  rows: Array<Record<string, unknown>>
  counts: { state: Record<string, number> }
  isEmpty: boolean
}
async function boot() {
  const adapter = sqliteAdapter()
  await adapter.open()
  await migrateOne(adapter, manifest)
  for (const companyId of [scope.company, 'another-company']) {
    const selected = { company: companyId, branches: null }
    const party = await callFn(
      'partner.savePartner',
      { id: `${companyId}-party`, kind: 'company', name: companyId },
      { adapter, manifest, scope: selected },
    )
    assert.notEqual((party.value as { ok?: boolean }).ok, false)
    const company = await callFn(
      'company.saveCompany',
      { id: companyId, partnerId: `${companyId}-party`, currency: 'VND' },
      { adapter, manifest, scope: selected },
    )
    assert.notEqual((company.value as { ok?: boolean }).ok, false)
  }
  return adapter
}
async function call(
  adapter: Adapter,
  name: string,
  input: Record<string, unknown>,
  companyId = scope.company,
) {
  return (
    await callFn(`hospitality_core.${name}`, input, {
      adapter,
      manifest,
      scope: { ...scope, company: companyId },
    })
  ).value
}
async function property(adapter: Adapter, id: string, name: string, companyId?: string) {
  await call(
    adapter,
    'saveProperty',
    { id, code: id, name, accommodationType: 'hotel', timezone: 'Asia/Ho_Chi_Minh' },
    companyId,
  )
}

test('Native room catalogue pages usage, related filters and scoped bed facts without changing legacy cleaning facets', async () => {
  const adapter = await boot()
  try {
    const seed = async (name: string, input: Record<string, unknown>, companyId = scope.company) => {
      const value = (
        await callFn(name, input, { adapter, manifest, scope: { company: companyId, branches: null } })
      ).value as { ok: boolean }
      assert.equal(value.ok, true, `${name}: ${JSON.stringify(value)}`)
    }
    for (const [id, companyId] of [
      ['catalog-main', scope.company],
      ['catalog-hidden', scope.company],
      ['catalog-foreign', 'another-company'],
    ]) {
      await seed('company.saveBranch', { id: `${id}-branch`, companyId, code: id, name: id }, companyId)
      await seed(
        'hospitality_core.saveProperty',
        {
          id,
          branchId: `${id}-branch`,
          code: id,
          name: id,
          accommodationType: 'hotel',
          timezone: 'Asia/Ho_Chi_Minh',
        },
        companyId,
      )
      for (const suffix of ['king', 'twin']) {
        await seed(
          'hospitality_core.saveRoomType',
          {
            id: `${id}-${suffix}`,
            propertyId: id,
            code: suffix,
            name: id === 'catalog-main' ? `Premium ${suffix}` : 'DO-NOT-EXPOSE ' + suffix,
            defaultCapacity: 2,
            maxAdults: 2,
            maxChildren: 0,
          },
          companyId,
        )
        await seed(
          'hospitality_core.saveBuilding',
          {
            id: `${id}-building-${suffix}`,
            propertyId: id,
            code: suffix,
            name:
              id === 'catalog-main' ? (suffix === 'king' ? 'Tòa Bắc' : 'Tòa Nam') : 'DO-NOT-EXPOSE ' + suffix,
          },
          companyId,
        )
        await seed(
          'hospitality_core.saveFloor',
          {
            id: `${id}-floor-${suffix}`,
            propertyId: id,
            buildingId: `${id}-building-${suffix}`,
            code: suffix,
            name: suffix === 'king' ? 'Tầng Một' : 'Tầng Hai',
            level: suffix === 'king' ? 1 : 2,
          },
          companyId,
        )
      }
      for (let index = 0; index < (id === 'catalog-main' ? 28 : 1); index++) {
        const suffix = index < 14 ? 'king' : 'twin'
        await seed(
          'hospitality_core.saveRoom',
          {
            id: `${id}-room-${index}`,
            propertyId: id,
            roomTypeId: `${id}-${suffix}`,
            buildingId: `${id}-building-${suffix}`,
            floorId: `${id}-floor-${suffix}`,
            code: String(100 + index),
            name: 'Room ' + index,
            capacity: 2,
          },
          companyId,
        )
      }
    }
    await seed('hospitality_core.saveBed', {
      id: 'catalog-queen',
      roomTypeId: 'catalog-main-king',
      type: 'queen',
      quantity: 2,
    })
    const refused = (await call(adapter, 'saveRoom', {
      id: 'capacity-refusal',
      propertyId: 'catalog-main',
      roomTypeId: 'catalog-main-king',
      buildingId: 'catalog-main-building-king',
      floorId: 'catalog-main-floor-king',
      code: 'TOO-LARGE',
      name: 'Capacity refusal',
      capacity: 4,
    })) as {
      ok: boolean
      errors: Array<{ field: string; code: string; messageKey: string; params?: { max: number } }>
    }
    assert.equal(refused.ok, false)
    assert.ok(
      refused.errors.some(
        (issue) =>
          issue.field === 'capacity' &&
          issue.code === 'capacity' &&
          issue.messageKey === 'hospitality_core.validation.capacity_exceeds_room_type' &&
          issue.params?.max === 2,
      ),
    )
    // Query fixtures deliberately give usage and cleaning different values.
    await adapter.run('UPDATE hospitality_core_room SET active = false WHERE id = ?', ['catalog-main-room-0'])
    await adapter.run("UPDATE hospitality_core_room SET status = 'available' WHERE id = ?", [
      'catalog-main-room-1',
    ])
    type CataloguePage = Page & {
      partial: boolean
      filterOptions: {
        propertyId: string
        roomTypes: Array<{ id: string }>
        floors: Array<{ id: string; name: string }>
      }
    }
    const search = async (
      input: Record<string, unknown> = {},
      branches: string[] | null = ['catalog-main-branch'],
    ) =>
      (
        await callFn(
          'hospitality_core.searchRooms',
          { roomCatalogue: true, propertyId: 'catalog-main', ...input },
          { adapter, manifest, scope: { company: scope.company, branches } },
        )
      ).value as unknown as CataloguePage
    const first = await search()
    assert.equal(first.total, 28)
    assert.equal(first.rows.length, 25)
    assert.equal(first.query.roomCatalogue, true)
    assert.deepEqual(first.counts.state, { all: 28, active: 27, inactive: 1 })
    assert.equal(first.partial, false)
    assert.equal(first.filterOptions.roomTypes.length, 2)
    assert.equal(first.filterOptions.floors.length, 2)
    assert.ok(first.filterOptions.floors.some((row) => row.name === 'Tòa Bắc · Tầng Một'))
    assert.deepEqual(first.rows[0]!.roomBeds, [{ type: 'queen', quantity: 2 }])
    assert.doesNotMatch(JSON.stringify(first), /DO-NOT-EXPOSE/)
    const second = await search({ page: 2 })
    assert.equal(new Set([...first.rows, ...second.rows].map((row) => row.id)).size, 28)
    const king = await search({ q: 'KING', pageSize: 5 })
    assert.equal(king.total, 14)
    assert.deepEqual(king.counts.state, { all: 14, active: 13, inactive: 1 })
    assert.equal((await search({ q: 'toa bac' })).total, 14)
    assert.equal((await search({ q: 'tang hai' })).total, 14)
    assert.equal(
      (await search({ roomTypeId: 'catalog-main-twin', floorId: 'catalog-main-floor-twin' })).total,
      14,
    )
    assert.equal(
      (await search({ roomTypeId: 'catalog-main-king', floorId: 'catalog-main-floor-twin' })).total,
      0,
    )
    assert.equal((await search({ state: 'inactive' })).rows[0]!.id, 'catalog-main-room-0')
    const lookup = async (name: string, input: Record<string, unknown>) =>
      (
        await callFn(
          `hospitality_core.${name}`,
          { propertyId: 'catalog-main', ...input },
          { adapter, manifest, scope: { company: scope.company, branches: ['catalog-main-branch'] } },
        )
      ).value as unknown as Array<{ id: string }>
    assert.deepEqual(
      (await lookup('lookupBuildings', { search: 'TOA BAC' })).map((row) => row.id),
      ['catalog-main-building-king'],
    )
    assert.deepEqual(
      (await lookup('lookupFloors', { search: 'tang hai' })).map((row) => row.id),
      ['catalog-main-floor-twin'],
    )
    for (let index = 0; index < 101; index++)
      await seed('hospitality_core.saveBuilding', {
        id: `fold-page-${index}`,
        propertyId: 'catalog-main',
        code: `F${index}`,
        name: `Candidate ${String(index).padStart(3, '0')}`,
      })
    assert.deepEqual(
      (await lookup('lookupBuildings', { search: 'toa', limit: 1 })).map((row) => row.id),
      ['catalog-main-building-king'],
      'Accent folding must search beyond the first candidate page',
    )
    await seed('hospitality_core.saveBuilding', {
      id: 'international-fold',
      propertyId: 'catalog-main',
      code: 'NINO',
      name: 'Café Niño'.normalize('NFD'),
    })
    assert.deepEqual(
      (await lookup('lookupBuildings', { search: 'CAFE NINO' })).map((row) => row.id),
      ['international-fold'],
    )
    assert.deepEqual(await lookup('lookupBuildings', { propertyId: 'catalog-hidden', search: 'toa' }), [])
    const legacy = (await call(adapter, 'searchRooms', {
      propertyId: 'catalog-main',
      state: 'available',
    })) as Page
    assert.equal(legacy.total, 1)
    assert.equal(legacy.rows[0]!.id, 'catalog-main-room-1')
    for (const propertyId of ['catalog-hidden', 'catalog-foreign']) {
      const hidden = await search({ propertyId })
      assert.equal(hidden.total, 0)
      assert.deepEqual(hidden.filterOptions.roomTypes, [])
      assert.deepEqual(hidden.filterOptions.floors, [])
    }
    await adapter.run(
      'UPDATE hospitality_core_room SET "roomTypeId" = ?, "buildingId" = ?, "floorId" = ? WHERE id = ?',
      [
        'catalog-hidden-king',
        'catalog-hidden-building-king',
        'catalog-hidden-floor-king',
        'catalog-main-room-27',
      ],
    )
    const corrupt = (await search({ q: '127' })).rows[0]!
    assert.equal(corrupt.roomType, null)
    assert.equal(corrupt.building, null)
    assert.equal(corrupt.floor, null)
    assert.deepEqual(corrupt.roomBeds, [])
    for (let index = 0; index < 1001; index++)
      await adapter.run(
        'INSERT INTO hospitality_core_bed (id, "companyId", "roomTypeId", type, quantity) VALUES (?, ?, ?, ?, ?)',
        ['overflow-bed-' + index, scope.company, 'catalog-main-king', 'queen', 1],
      )
    const bounded = await search({ q: '100' })
    assert.equal(bounded.partial, true)
    assert.deepEqual(
      bounded.rows[0]!.roomBeds,
      [],
      'An incomplete bed set must not be presented as a complete summary',
    )
  } finally {
    await adapter.close()
  }
})

test('Hospitality catalogue readiness matches the workbench and counts only the scoped page', async () => {
  const adapter = await boot()
  try {
    for (const [id, code, name, companyId] of [
      ['readiness-property', 'RDY', 'Readiness property', scope.company],
      ['foreign-readiness', 'FRN', 'Foreign property', 'another-company'],
    ]) {
      const saved = (await call(
        adapter,
        'saveProperty',
        { id, code, name, accommodationType: 'hotel', timezone: 'Asia/Ho_Chi_Minh' },
        companyId,
      )) as { ok: boolean }
      assert.equal(saved.ok, true, JSON.stringify(saved))
    }
    for (const [id, name, propertyId, companyId] of [
      ['readiness-a', 'A type', 'readiness-property', scope.company],
      ['readiness-b', 'B type', 'readiness-property', scope.company],
      ['readiness-foreign', 'Foreign type', 'foreign-readiness', 'another-company'],
    ]) {
      const saved = (await call(
        adapter,
        'saveRoomType',
        { id, propertyId, code: name.split(' ')[0]!, name, defaultCapacity: 2 },
        companyId,
      )) as { ok: boolean }
      assert.equal(saved.ok, true, JSON.stringify(saved))
    }
    await call(adapter, 'saveBuilding', {
      id: 'readiness-tower',
      propertyId: 'readiness-property',
      code: 'A',
      name: 'Tower A',
    })
    await call(adapter, 'saveFloor', {
      id: 'readiness-floor',
      propertyId: 'readiness-property',
      buildingId: 'readiness-tower',
      code: '1',
      name: 'Floor 1',
      level: 1,
    })
    await call(adapter, 'saveRoom', {
      id: 'readiness-room',
      propertyId: 'readiness-property',
      roomTypeId: 'readiness-a',
      buildingId: 'readiness-tower',
      floorId: 'readiness-floor',
      code: '101',
      name: 'Room 101',
      capacity: 2,
    })
    // Association metadata is the fixture here; binary ingestion and image validation
    // have their own producer tests and are not bypassed by a product command.
    const image = async (
      id: string,
      owner: string,
      kind: 'property' | 'roomType',
      primary: boolean,
      companyId = scope.company,
    ) => {
      const now = new Date().toISOString(),
        targetKey = `${kind === 'roomType' ? 'room-type' : kind}:${owner}`
      await adapter.run(
        'INSERT INTO storage_attachment (id, "companyId", name, kind, url, mimetype, size, public, "createdAt") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          id,
          companyId,
          'Synthetic image metadata',
          'url',
          'https://example.invalid/synthetic.png',
          'image/png',
          1,
          0,
          now,
        ],
      )
      await adapter.run(
        'INSERT INTO hospitality_core_content_image (id, "companyId", "attachmentId", "propertyId", "roomTypeId", "targetKey", "primarySlot", category, sequence, "primary", "createdAt", "updatedAt") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          id,
          companyId,
          id,
          kind === 'property' ? owner : null,
          kind === 'roomType' ? owner : null,
          targetKey,
          primary ? targetKey : null,
          'room',
          1,
          Number(primary),
          now,
          now,
        ],
      )
    }
    for (let i = 0; i < 5; i++) await image(`property-image-${i}`, 'readiness-property', 'property', i === 0)
    for (let i = 0; i < 3; i++) await image(`type-a-image-${i}`, 'readiness-a', 'roomType', i === 0)
    for (let i = 0; i < 2; i++) await image(`type-b-image-${i}`, 'readiness-b', 'roomType', i === 0)
    for (let i = 0; i < 3; i++)
      await image(`foreign-image-${i}`, 'readiness-foreign', 'roomType', i === 0, 'another-company')
    const held = (
      (await call(adapter, 'getPropertyProfile', { id: 'readiness-property' })) as {
        property: { version: number }
      }
    ).property
    await call(adapter, 'saveContentLocale', {
      propertyId: 'readiness-property',
      locale: 'vi',
      title: 'VI',
      description: 'Private VI description',
      expectedVersion: 0,
      expectedPropertyVersion: held.version,
      requestKey: 'readiness-vi',
    })
    const revised = (
      (await call(adapter, 'getPropertyProfile', { id: 'readiness-property' })) as {
        property: { version: number }
      }
    ).property
    await call(adapter, 'saveContentLocale', {
      propertyId: 'readiness-property',
      locale: 'en',
      title: 'EN',
      description: 'Private EN description',
      expectedVersion: 0,
      expectedPropertyVersion: revised.version,
      requestKey: 'readiness-en',
    })
    const groupedParameters: unknown[][] = []
    const recording: Adapter = {
      ...adapter,
      all: async (sql, values = []) => {
        if (sql.includes('hospitality_core_content_image') && /GROUP BY/i.test(sql))
          groupedParameters.push([...values])
        return adapter.all(sql, values)
      },
    }
    const first = (await call(recording, 'searchRoomTypes', {
      pageSize: 1,
      propertyId: 'readiness-property',
    })) as Page
    assert.equal(first.total, 2)
    assert.equal(first.rows[0]!.id, 'readiness-a')
    assert.equal(first.rows[0]!.roomCount, 1)
    assert.equal(first.rows[0]!.photoCount, 3)
    assert.equal(first.rows[0]!.photoState, 'sufficient')
    assert.ok(groupedParameters.length > 0)
    for (const params of groupedParameters) {
      assert.ok(params.includes('readiness-a'))
      assert.ok(
        !params.includes('readiness-b') && !params.includes('readiness-foreign'),
        'aggregate ids belong to the current page only',
      )
    }
    const second = (await call(adapter, 'searchRoomTypes', {
      page: 2,
      pageSize: 1,
      propertyId: 'readiness-property',
    })) as Page
    assert.equal(second.rows[0]!.roomCount, 0)
    assert.equal(second.rows[0]!.photoCount, 2)
    assert.equal(second.rows[0]!.photoState, 'missing')
    const properties = (await call(adapter, 'searchProperties', { q: 'Readiness property' })) as Page
    const workbench = (await call(adapter, 'getPropertyWorkbench', { propertyId: 'readiness-property' })) as {
      missingContent: Array<{ code: string }>
    }
    assert.equal(properties.rows.length, 1)
    assert.equal(properties.rows[0]!.missingContentCount, 2)
    assert.equal(properties.rows[0]!.missingContentCount, workbench.missingContent.length)
    assert.doesNotMatch(JSON.stringify(properties), /Private (VI|EN) description|synthetic\.png/)
    await adapter.run('DELETE FROM hospitality_core_content_image WHERE id = ?', ['type-a-image-2'])
    const afterRemoval = (await call(adapter, 'searchRoomTypes', {
      pageSize: 1,
      propertyId: 'readiness-property',
    })) as Page
    assert.equal(afterRemoval.rows[0]!.photoCount, 2)
    assert.equal(
      afterRemoval.rows[0]!.photoState,
      'missing',
      'removing an image immediately removes the sufficient-photo fact',
    )
    const branchDenied = await callFn(
      'hospitality_core.searchRoomTypes',
      {},
      { adapter, manifest, scope: { company: scope.company, branches: ['outside'] } },
    )
    assert.deepEqual((branchDenied.value as Page).rows, [])
  } finally {
    await adapter.close()
  }
})

test('Hospitality collection reads return bounded stable pages, clamp old URLs, and preserve company isolation', async () => {
  const adapter = await boot()
  try {
    for (let i = 0; i < 106; i++)
      await property(adapter, `p-${String(i).padStart(3, '0')}`, `Hotel ${String(i).padStart(3, '0')}`)
    await property(adapter, 'foreign', 'Hotel 000 private', 'another-company')
    const scoped = (
      await callFn(
        'hospitality_core.searchProperties',
        {},
        {
          adapter,
          manifest,
          scope: { company: scope.company, companies: [scope.company, 'another-company'], branches: null },
        },
      )
    ).value as Page
    assert.equal(
      scoped.rows.some((row) => row.id === 'foreign'),
      false,
      'allowed companies do not override the active company',
    )
    const first = (await call(adapter, 'searchProperties', { page: 1, pageSize: 1000 })) as Page
    assert.equal(first.rows.length, 100)
    assert.equal(first.query.pageSize, 100)
    assert.equal(first.total, 106)
    assert.equal(first.isEmpty, false)
    assert.equal(
      first.rows.some((row) => row.id === 'foreign'),
      false,
    )
    const last = (await call(adapter, 'searchProperties', { page: 999, pageSize: 25 })) as Page
    assert.equal(last.page, 5)
    assert.equal(last.pages, 5)
    assert.equal(last.rows.length, 6)
    assert.equal(last.query.page, 5)
    assert.deepEqual(
      last.rows.map((row) => row.id),
      ['p-100', 'p-101', 'p-102', 'p-103', 'p-104', 'p-105'],
    )
    const reverse = (await call(adapter, 'searchProperties', {
      pageSize: 3,
      direction: 'desc',
      sort: 'name',
    })) as Page
    assert.deepEqual(
      reverse.rows.map((row) => row.id),
      ['p-105', 'p-104', 'p-103'],
    )
  } finally {
    await adapter.close()
  }
})

test('Hospitality collection search treats wildcard text literally and distinguishes filtered empty from first use', async () => {
  const adapter = await boot()
  try {
    await property(adapter, 'literal', '100%_Hotel')
    await property(adapter, 'ordinary', '1000Hotel')
    const found = (await call(adapter, 'searchProperties', { q: '%_' })) as Page
    assert.deepEqual(
      found.rows.map((row) => row.id),
      ['literal'],
    )
    const filtered = (await call(adapter, 'searchProperties', { q: 'not a hotel' })) as Page
    assert.equal(filtered.total, 0)
    assert.equal(filtered.isEmpty, false)
    assert.deepEqual(filtered.rows, [])
    const empty = (await call(adapter, 'searchProperties', {}, 'empty-company')) as Page
    assert.equal(empty.total, 0)
    assert.equal(empty.isEmpty, true)
    const normalized = (await call(adapter, 'searchProperties', {
      sort: 'unknown',
      state: 'unknown',
      direction: 'unknown',
      page: -1,
      pageSize: 0,
    })) as Page
    assert.equal(normalized.query.sort, 'name')
    assert.equal(normalized.query.state, 'all')
    assert.equal(normalized.query.direction, 'asc')
    assert.equal(normalized.query.page, 1)
    assert.equal(normalized.query.pageSize, 25)
  } finally {
    await adapter.close()
  }
})

test('Every Hospitality collection descriptor reads its real model and finite facet vocabulary', async () => {
  const adapter = await boot()
  try {
    for (const definition of hospitalityCollections) {
      const value = (await call(adapter, definition.name, {})) as Page
      assert.equal(value.total, 0, definition.name)
      assert.deepEqual(Object.keys(value.counts.state).sort(), [...definition.states].sort(), definition.name)
      assert.ok(value.rows.length <= 100, definition.name)
    }
  } finally {
    await adapter.close()
  }
})

test('Hospitality priority queues page grouped states globally with stable ties and an unknown-state tail', async () => {
  const probe = defineModule({
    name: 'hospitality_queue_probe',
    depends: ['hospitality_core'],
    functions: {
      search: collectionSearchFunction({
        name: 'search',
        model: 'hospitality_core.Property',
        fields: ['id', 'name', 'lifecycle'],
        search: ['name'],
        sort: ['attention', 'name'],
        defaultSort: 'attention',
        state: 'lifecycle',
        states: ['all', 'review', 'active'],
        stateGroups: { review: ['draft', 'stopped'] },
        stateAliases: { draft: 'review' },
        prioritySort: { name: 'attention', groups: [['draft'], ['draft', 'active']], within: 'name' },
      }),
    },
  })
  const queueModules = [...modules, probe]
  const queueManifest = compose(queueModules, { headless: true, companies: true })
  const adapter = await boot()
  const search = async (args: Record<string, unknown>) =>
    (await callFn('hospitality_queue_probe.search', args, { adapter, manifest: queueManifest, scope }))
      .value as Page
  try {
    for (let index = 0; index < 8; index++) {
      const id = `queue-${index}`
      await property(adapter, id, 'Queue')
      await adapter.run('UPDATE hospitality_core_property SET lifecycle = ? WHERE id = ?', [
        index < 3 ? 'draft' : index < 6 ? 'active' : 'stopped',
        id,
      ])
    }
    await property(adapter, 'foreign-queue', 'Queue', 'another-company')
    const first = await search({ pageSize: 4 })
    assert.deepEqual(
      first.rows.map((row) => row.id),
      ['queue-0', 'queue-1', 'queue-2', 'queue-3'],
    )
    assert.deepEqual(first.counts.state, { all: 8, review: 5, active: 3 })
    const second = await search({ pageSize: 4, page: 2 })
    assert.deepEqual(
      second.rows.map((row) => row.id),
      ['queue-4', 'queue-5', 'queue-6', 'queue-7'],
    )
    assert.equal(new Set([...first.rows, ...second.rows].map((row) => row.id)).size, 8)
    assert.deepEqual(
      (await search({ state: 'draft', pageSize: 4, page: 2 })).rows.map((row) => row.id),
      ['queue-7'],
    )
    assert.equal((await search({ state: 'draft' })).query.state, 'review')
    assert.deepEqual(
      (await search({ direction: 'desc', pageSize: 3 })).rows.map((row) => row.id),
      ['queue-6', 'queue-7', 'queue-3'],
    )
    assert.equal((await search({ page: 999, pageSize: 3 })).page, 3)
    assert.equal((await search({ q: 'missing' })).total, 0)
  } finally {
    await adapter.close()
  }
})
