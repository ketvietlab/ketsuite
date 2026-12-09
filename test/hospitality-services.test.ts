import { roomFixtureCall } from './helpers/hospitality-room-fixture.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { callFn, compose, migrateOne, sqliteAdapter } from '@ketvietlab/ketjs'
import type { Adapter, Row } from '@ketvietlab/ketjs'
import { address, company, hospitalityCore, partner, product, storage, uom } from '@ketvietlab/ketsuite'
import { addCalendarDays, dateKeyIn } from '../packages/ketsuite/src/modules/hospitality_core/calendar.ts'
import backend from '@ketvietlab/ketsuite/backend'

const modules = [address, partner, company, storage, backend, uom, product, hospitalityCore]
const manifest = compose(modules, { headless: true, companies: true })
const serviceDay = dateKeyIn(new Date(), 'UTC')
const nextServiceDay = addCalendarDays(serviceDay, 1)
const departureDay = addCalendarDays(serviceDay, 2)
const scope = { company: 'acme', branches: null }
const call = (name: string, args: Record<string, unknown>, adapter: Adapter) =>
  roomFixtureCall(name, args, { adapter, manifest, scope })

async function boot(): Promise<Adapter> {
  const adapter = sqliteAdapter()
  await adapter.open()
  await migrateOne(adapter, manifest)
  await call('partner.savePartner', { id: 'company-party', name: 'Hotel company', kind: 'company' }, adapter)
  await call(
    'company.saveCompany',
    { id: 'acme', code: 'ACME', partnerId: 'company-party', currency: 'VND' },
    adapter,
  )
  await call('partner.savePartner', { id: 'guest', kind: 'person', name: 'Nguyễn An' }, adapter)
  await call('uom.saveUnit', { id: 'unit', name: 'Lần', relativeFactor: '1' }, adapter)
  await call(
    'product.saveTemplate',
    {
      id: 'breakfast-template',
      name: 'Bữa sáng',
      type: 'service',
      uomId: 'unit',
      listPrice: '25',
      saleOk: true,
    },
    adapter,
  )
  await call(
    'product.saveVariant',
    { id: 'breakfast', templateId: 'breakfast-template', defaultCode: 'BF', combinationKey: '' },
    adapter,
  )
  await call(
    'product.saveTemplate',
    {
      id: 'water-template',
      name: 'Nước suối',
      type: 'goods',
      uomId: 'unit',
      listPrice: '15',
      saleOk: true,
    },
    adapter,
  )
  await call(
    'product.saveVariant',
    { id: 'water', templateId: 'water-template', defaultCode: 'WATER', combinationKey: '' },
    adapter,
  )
  await call(
    'hospitality_core.saveProperty',
    { id: 'hotel', code: 'HCM', name: 'Két Hotel', accommodationType: 'hotel', timezone: 'UTC' },
    adapter,
  )
  await call(
    'hospitality_core.saveRoomType',
    { id: 'deluxe', propertyId: 'hotel', code: 'DLX', name: 'Deluxe', baseRate: '100' },
    adapter,
  )
  await call(
    'hospitality_core.saveRoom',
    { id: '101', propertyId: 'hotel', roomTypeId: 'deluxe', code: '101', name: '101' },
    adapter,
  )
  await call(
    'hospitality_core.saveRatePlan',
    {
      id: 'bar',
      propertyId: 'hotel',
      roomTypeId: 'deluxe',
      code: 'BAR',
      name: 'Best rate',
      rateType: 'nightly',
      amount: '100',
    },
    adapter,
  )
  const profile = (await call('hospitality_core.getPropertyProfile', { id: 'hotel' }, adapter)).value as Row
  const opened = (
    await call(
      'hospitality_core.setPropertyLifecycle',
      {
        propertyId: 'hotel',
        lifecycle: 'active',
        expectedVersion: (profile.property as Row | null)?.version ?? 0,
        requestKey: 'services-fixture-open-property',
      },
      adapter,
    )
  ).value as Row
  assert.equal(opened.ok, true, JSON.stringify(opened))
  const reservation = await call(
    'hospitality_core.createReservation',
    {
      id: 'reservation',
      propertyId: 'hotel',
      roomTypeId: 'deluxe',
      partnerId: 'guest',
      bookingType: 'nightly',
      checkIn: `${serviceDay}T14:00:00.000Z`,
      checkOut: `${departureDay}T12:00:00.000Z`,
      rate: '100',
      createdAt: '2026-08-20T00:00:00.000Z',
    },
    adapter,
  )
  assert.equal((reservation.value as Row).ok, true, JSON.stringify(reservation.value))
  return adapter
}

test('hospitality services: property fees are validated and enter the OTA content feed', async () => {
  const adapter = await boot()
  try {
    const saved = await call(
      'hospitality_core.savePropertyCharge',
      {
        id: 'city-tax',
        propertyId: 'hotel',
        chargeType: 'city_tax',
        name: 'Thuế thành phố',
        amount: '20',
        active: true,
      },
      adapter,
    )
    assert.equal((saved.value as Row).ok, true)
    const changes = await adapter.all(
      'SELECT "resourceType", "resourceId" FROM hospitality_core_content_change WHERE "resourceType" = ?',
      ['property_charge'],
    )
    assert.deepEqual(
      changes.map((row) => ({ ...row })),
      [{ resourceType: 'property_charge', resourceId: 'city-tax' }],
    )

    const duplicate = await call(
      'hospitality_core.savePropertyCharge',
      {
        id: 'city-tax-2',
        propertyId: 'hotel',
        chargeType: 'city_tax',
        name: 'Thuế thành phố',
        amount: '30',
      },
      adapter,
    )
    assert.equal((duplicate.value as Row).ok, false)
  } finally {
    await adapter.close()
  }
})

test('hospitality services: once and per-night materialisation is idempotent and auditable', async () => {
  const adapter = await boot()
  try {
    const once = {
      id: 'breakfast-once',
      reservationId: 'reservation',
      productId: 'breakfast',
      recurrence: 'once',
    }
    assert.equal(((await call('hospitality_core.saveExtraLine', once, adapter)).value as Row).ok, true)
    const first = (await call('hospitality_core.materializeExtraLine', { id: 'breakfast-once' }, adapter))
      .value as Row
    const retry = (await call('hospitality_core.materializeExtraLine', { id: 'breakfast-once' }, adapter))
      .value as Row
    assert.equal(first.existing, false)
    assert.equal(retry.existing, true)
    assert.equal(retry.chargeId, first.chargeId)

    await call(
      'hospitality_core.saveExtraLine',
      {
        id: 'breakfast-nightly',
        reservationId: 'reservation',
        productId: 'breakfast',
        recurrence: 'per_night',
        unitPrice: '10',
      },
      adapter,
    )
    for (const serviceDate of [serviceDay, nextServiceDay, nextServiceDay])
      await call('hospitality_core.materializeExtraLine', { id: 'breakfast-nightly', serviceDate }, adapter)
    const outside = (
      await call(
        'hospitality_core.materializeExtraLine',
        { id: 'breakfast-nightly', serviceDate: departureDay },
        adapter,
      )
    ).value as Row
    assert.equal(outside.ok, false)
    assert.equal(((outside.errors as Row[])[0] as Row).code, 'extra_service_date')

    const lines = (await call('hospitality_core.listExtraLines', { propertyId: 'hotel' }, adapter))
      .value as Row[]
    assert.deepEqual(
      lines.map((line) => [line.id, line.materializedCount, line.materializedAmount]),
      [
        ['breakfast-once', 1, '25'],
        ['breakfast-nightly', 2, '20'],
      ],
    )
    assert.equal(
      (await adapter.all('SELECT "amountTotal" FROM hospitality_core_folio'))[0]!.amountTotal,
      '245',
    )
    await call(
      'hospitality_core.cancelReservation',
      { id: 'reservation', reason: 'guest request', at: new Date().toISOString() },
      adapter,
    )
    const voided = (await call('hospitality_core.listServiceCharges', { propertyId: 'hotel' }, adapter))
      .value as Row[]
    assert.equal(voided.length, 3)
    assert.equal(
      voided.every((charge) => charge.state === 'void'),
      true,
    )
    const resetLines = (await call('hospitality_core.listExtraLines', { propertyId: 'hotel' }, adapter))
      .value as Row[]
    assert.equal(
      resetLines.every((line) => line.materializedCount === 0),
      true,
    )
  } finally {
    await adapter.close()
  }
})

test('hospitality services: product-backed minibar charges require external stock fulfilment evidence', async () => {
  const adapter = await boot()
  try {
    const folioId = String((await adapter.all('SELECT id FROM hospitality_core_folio'))[0]!.id)
    const base = {
      id: 'minibar-water',
      folioId,
      description: 'Nước suối minibar',
      type: 'minibar',
      quantity: '2',
      unitPrice: '15',
      sourceKey: 'stock-authority:movement-1',
    }

    const missingProduct = (await call('hospitality_core.addCharge', base, adapter)).value as Row
    assert.equal(missingProduct.ok, false)
    assert.equal((missingProduct.errors as Row[])[0]!.code, 'minibar_product_required')

    const serviceProduct = (
      await call('hospitality_core.addCharge', { ...base, productId: 'breakfast' }, adapter)
    ).value as Row
    assert.equal(serviceProduct.ok, false)
    assert.equal(
      (serviceProduct.errors as Row[]).some((problem) => problem.code === 'minibar_goods_required'),
      true,
    )

    const missingFulfilment = (
      await call('hospitality_core.addCharge', { ...base, productId: 'water', uomId: 'unit' }, adapter)
    ).value as Row
    assert.equal(missingFulfilment.ok, false)
    assert.equal(
      (missingFulfilment.errors as Row[]).some((problem) => problem.code === 'minibar_fulfillment_required'),
      true,
    )

    const posted = (
      await call(
        'hospitality_core.addCharge',
        {
          ...base,
          productId: 'water',
          uomId: 'unit',
          fulfillmentKind: 'external_stock',
        },
        adapter,
      )
    ).value as Row
    assert.equal(posted.ok, true, JSON.stringify(posted.errors))
    const charge = (
      await adapter.all(
        'SELECT "productId", "uomId", type, "fulfillmentKind", amount FROM hospitality_core_charge WHERE id = ?',
        [base.id],
      )
    )[0]!
    assert.deepEqual(
      { ...charge },
      {
        productId: 'water',
        uomId: 'unit',
        type: 'minibar',
        fulfillmentKind: 'external_stock',
        amount: '30',
      },
    )

    const changedReplay = (
      await call(
        'hospitality_core.addCharge',
        {
          ...base,
          productId: 'water',
          uomId: 'unit',
          fulfillmentKind: 'external_stock',
          quantity: '3',
        },
        adapter,
      )
    ).value as Row
    assert.equal(changedReplay.ok, false)
    assert.equal((changedReplay.errors as Row[])[0]!.code, 'charge_id_reused')
  } finally {
    await adapter.close()
  }
})

test('hospitality services: externally fulfilled extra lines cannot bypass their connector', async () => {
  const adapter = await boot()
  try {
    const saved = (
      await call(
        'hospitality_core.saveExtraLine',
        {
          id: 'minibar-intent',
          reservationId: 'reservation',
          productId: 'water',
          chargeType: 'minibar',
          fulfillmentKind: 'external_stock',
          recurrence: 'once',
        },
        adapter,
      )
    ).value as Row
    assert.equal(saved.ok, true, JSON.stringify(saved.errors))

    const direct = (await call('hospitality_core.materializeExtraLine', { id: 'minibar-intent' }, adapter))
      .value as Row
    assert.equal(direct.ok, false)
    assert.equal((direct.errors as Row[])[0]!.code, 'external_fulfillment_required')
    assert.equal(
      Number(
        (
          await adapter.all('SELECT COUNT(*) AS count FROM hospitality_core_charge WHERE "extraLineId" = ?', [
            'minibar-intent',
          ])
        )[0]!.count,
      ),
      0,
    )
  } finally {
    await adapter.close()
  }
})

test('hospitality services: per-unit requests have caller idempotency and posted lines are immutable', async () => {
  const adapter = await boot()
  try {
    const line = {
      id: 'laundry',
      stayId: 'reservation:stay',
      productId: 'breakfast',
      description: 'Giặt ủi',
      unitPrice: '2',
      recurrence: 'per_unit',
    }
    await call('hospitality_core.saveExtraLine', line, adapter)
    for (const requestKey of ['laundry-bag-1', 'laundry-bag-1', 'laundry-bag-2'])
      await call(
        'hospitality_core.materializeExtraLine',
        { id: 'laundry', requestKey, quantity: '3' },
        adapter,
      )
    assert.equal(
      (
        await adapter.all('SELECT COUNT(*) AS n FROM hospitality_core_charge WHERE "extraLineId" = ?', [
          'laundry',
        ])
      )[0]!.n,
      2,
    )

    const changed = (await call('hospitality_core.saveExtraLine', { ...line, unitPrice: '999' }, adapter))
      .value as Row
    assert.equal(changed.ok, false)
    assert.equal(((changed.errors as Row[])[0] as Row).code, 'extra_line_materialized')
    assert.equal(
      (await adapter.all('SELECT "unitPrice" FROM hospitality_core_extra_line WHERE id = ?', ['laundry']))[0]!
        .unitPrice,
      '2',
    )
  } finally {
    await adapter.close()
  }
})

test('hospitality services: invalid targets and unsaleable products never create service intentions', async () => {
  const adapter = await boot()
  try {
    const both = (
      await call(
        'hospitality_core.saveExtraLine',
        {
          id: 'invalid-target',
          reservationId: 'reservation',
          stayId: 'reservation:stay',
          productId: 'breakfast',
        },
        adapter,
      )
    ).value as Row
    assert.equal(both.ok, false)
    assert.equal(((both.errors as Row[])[0] as Row).code, 'extra_line_target')

    await adapter.run('UPDATE product_template SET "saleOk" = ? WHERE id = ?', [false, 'breakfast-template'])
    const unsaleable = (
      await call(
        'hospitality_core.saveExtraLine',
        { id: 'invalid-product', reservationId: 'reservation', productId: 'breakfast' },
        adapter,
      )
    ).value as Row
    assert.equal(unsaleable.ok, false)
    assert.equal(((unsaleable.errors as Row[])[0] as Row).code, 'product_not_saleable')
    assert.equal((await adapter.all('SELECT COUNT(*) AS n FROM hospitality_core_extra_line'))[0]!.n, 0)
  } finally {
    await adapter.close()
  }
})

test('Hospitality service records reject stale, relocated and already charged edits and isolate lookup scope', async () => {
  const adapter = await boot()
  const value = async (name: string, args: Record<string, unknown>) =>
    (await call(name, args, adapter)).value as Row
  const codes = (r: Row) => ((r.errors as Row[]) ?? []).map((e) => e.code)
  try {
    const input = {
      id: 'editable',
      propertyId: 'hotel',
      reservationId: 'reservation',
      productId: 'breakfast',
      quantity: '1',
      unitPrice: '25',
      expectedVersion: 0,
      requestKey: 'service-create-record',
    }
    assert.equal((await value('hospitality_core.saveExtraLine', input)).ok, true)
    assert.equal((await value('hospitality_core.saveExtraLine', input)).ok, true)
    const read = (await value('hospitality_core.getServiceRecord', { id: 'editable' })).record as Row
    assert.equal(read.version, 1)
    assert.equal(read.locked, false)
    assert.equal(read.target, 'reservation:reservation')
    assert.equal(read.unitName, 'Lần')
    const services = await value('hospitality_core.searchServices', { propertyId: 'hotel', pageSize: 10 })
    const listed = (services.rows as Row[]).find((row) => row.id === 'editable')!
    assert.equal(listed.targetCode, 'RESERVATION')
    assert.equal(listed.recurrence, 'once')
    assert.equal(listed.fulfillmentKind, 'none')
    assert.equal(Number(listed.unitPrice), 25)

    const products = (
      await call(
        'hospitality_core.lookupServiceProducts',
        { propertyId: 'hotel', search: 'Bữa', limit: 1 },
        adapter,
      )
    ).value as Row[]
    assert.equal(products.length, 1)
    assert.equal(products[0]?.unitName, 'Lần')
    const targets = (
      await call(
        'hospitality_core.lookupServiceTargets',
        { propertyId: 'hotel', search: 'Nguyễn', limit: 1 },
        adapter,
      )
    ).value as Row[]
    assert.equal(targets[0]?.id, 'reservation:reservation')
    const edited = { ...input, expectedVersion: 1, quantity: '2', requestKey: 'service-edit-record' }
    assert.equal((await value('hospitality_core.saveExtraLine', edited)).ok, true)
    assert.ok(
      codes(
        await value('hospitality_core.saveExtraLine', {
          ...edited,
          quantity: '3',
          requestKey: 'service-edit-stale',
        }),
      ).includes('transition_conflict'),
    )
    assert.ok(
      codes(
        await value('hospitality_core.saveExtraLine', {
          ...edited,
          expectedVersion: 2,
          propertyId: 'elsewhere',
          requestKey: 'service-relocate-attempt',
        }),
      ).includes('property_mismatch'),
    )
    assert.equal(
      (
        await value('hospitality_core.materializeExtraLine', {
          id: 'editable',
          expectedVersion: 2,
          requestKey: 'service-materialize-one',
        })
      ).ok,
      true,
    )
    const charged = (await value('hospitality_core.getServiceRecord', { id: 'editable' })).record as Row
    assert.equal(charged.locked, true)
    assert.ok(
      codes(
        await value('hospitality_core.saveExtraLine', {
          ...edited,
          quantity: '3',
          expectedVersion: charged.version,
          requestKey: 'service-rewrite-charged',
        }),
      ).includes('extra_line_materialized'),
    )
    const restricted = await callFn(
      'hospitality_core.getServiceRecord',
      { id: 'editable' },
      { adapter, manifest, scope: { company: 'acme', branches: ['foreign-branch'] } },
    )
    assert.equal((restricted.value as Row).record, null)
    const deniedLookup = await callFn(
      'hospitality_core.lookupServiceTargets',
      { propertyId: 'hotel' },
      { adapter, manifest, scope: { company: 'acme', branches: ['foreign-branch'] } },
    )
    assert.deepEqual(deniedLookup.value, [])
    const foreign = await callFn(
      'hospitality_core.getServiceRecord',
      { id: 'editable' },
      { adapter, manifest, scope: { company: 'other', branches: null } },
    )
    assert.equal((foreign.value as Row).record, null)
  } finally {
    await adapter.close()
  }
})

test('Hospitality service worklist derives charge evidence and current guest context without conflating recurrence or stock', async () => {
  const adapter = await boot()
  const value = async (name: string, args: Record<string, unknown> = {}) =>
    (await call(name, args, adapter)).value as Row
  const row = async (id: string) =>
    ((await value('hospitality_core.searchServices', { propertyId: 'hotel', q: id })).rows as Row[])[0]!
  try {
    for (const [id, recurrence, productId, fulfillmentKind] of [
      ['daily-service', 'per_night', 'breakfast', 'none'],
      ['stock-service', 'once', 'water', 'external_stock'],
    ]) {
      assert.equal(
        (
          await value('hospitality_core.saveExtraLine', {
            id,
            description: id,
            propertyId: 'hotel',
            reservationId: 'reservation',
            productId,
            quantity: '1',
            unitPrice: '25',
            recurrence,
            fulfillmentKind,
          })
        ).ok,
        true,
      )
    }
    let daily = await row('daily-service')
    assert.equal(daily.chargeState, 'unposted')
    assert.equal(daily.chargeCount, 0)
    assert.equal(daily.guestName, 'Nguyễn An')
    assert.equal(daily.roomCode, '')
    assert.equal(daily.unitName, 'Lần')
    assert.equal(daily.locked, false)
    assert.match(String(daily.folioHref), /^\/admin\/hospitality\/folios\//)
    assert.equal('partner' in daily, false)
    assert.equal('folio' in daily, false)
    const source = (await value('hospitality_core.getServiceRecord', { id: 'daily-service' })).record as Row
    await adapter.run('UPDATE hospitality_core_stay SET "currentRoomId" = ? WHERE "reservationId" = ?', [
      '101',
      'reservation',
    ])
    daily = await row('daily-service')
    assert.equal(daily.roomCode, '101', 'reservation-backed services resolve the current stay room')
    for (const serviceDate of [serviceDay, nextServiceDay]) {
      const posted = await value('hospitality_core.materializeExtraLine', {
        id: 'daily-service',
        serviceDate,
      })
      assert.equal(posted.ok, true, JSON.stringify(posted))
    }
    daily = await row('daily-service')
    assert.equal(daily.chargeState, 'posted')
    assert.equal(daily.chargeCount, 2)
    const charged = await value('hospitality_core.searchServices', { state: 'charged', pageSize: 1 })
    assert.equal(charged.total, 1, 'two nightly charges are one service in the charged facet')
    assert.equal((charged.rows as Row[])[0]?.id, 'daily-service')
    assert.equal(daily.recurrence, 'per_night')
    assert.equal(daily.active, true)
    assert.equal(daily.locked, true)
    // Evidence projection handles legacy void entries as well as active entries.
    await adapter.run(
      'UPDATE hospitality_core_charge SET state = ? WHERE "extraLineId" = ? AND "serviceDate" = ?',
      ['void', 'daily-service', serviceDay],
    )
    daily = await row('daily-service')
    assert.equal(daily.chargeState, 'posted')
    assert.equal(daily.chargeCount, 1)
    assert.equal(daily.voidedChargeCount, 1)
    await adapter.run('UPDATE hospitality_core_charge SET state = ? WHERE "extraLineId" = ?', [
      'void',
      'daily-service',
    ])
    daily = await row('daily-service')
    assert.equal(daily.chargeState, 'voided')
    assert.equal(daily.chargeCount, 0)
    assert.equal(daily.voidedChargeCount, 2)
    assert.equal(daily.locked, true, 'voiding never makes the original service editable again')
    const detail = (await value('hospitality_core.getServiceRecord', { id: 'daily-service' })).record as Row
    for (const key of [
      'chargeState',
      'chargeCount',
      'voidedChargeCount',
      'guestName',
      'roomCode',
      'locked',
      'folioHref',
    ])
      assert.equal(detail[key], daily[key], key)
    const stock = await row('stock-service')
    assert.equal(stock.chargeState, 'unposted', 'requiring stock is not proof of dispatch or a charge')
    assert.equal(stock.fulfillmentKind, 'external_stock')
    assert.equal(stock.locked, false)
    await adapter.run('UPDATE hospitality_core_folio SET state = ? WHERE id = ?', ['closed', source.folioId])
    assert.equal((await row('stock-service')).locked, true)
    const page = await value('hospitality_core.searchServices', { pageSize: 1, page: 1 })
    assert.equal((page.rows as Row[]).length, 1)
    assert.equal(page.total, 2)
    for (const selected of [
      { company: 'other', branches: null },
      { company: 'acme', branches: ['foreign'] },
    ]) {
      const denied = await callFn(
        'hospitality_core.searchServices',
        {},
        { adapter, manifest, scope: selected },
      )
      assert.deepEqual((denied.value as Row).rows, [])
      const record = await callFn(
        'hospitality_core.getServiceRecord',
        { id: 'daily-service' },
        { adapter, manifest, scope: selected },
      )
      assert.equal((record.value as Row).record, null)
    }
  } finally {
    await adapter.close()
  }
})

test('Hospitality service search follows guest, booking and current room with scoped operational facets', async () => {
  const adapter = await boot()
  const value = async (
    name: string,
    args: Record<string, unknown> = {},
    selected: { company: string; branches: string[] | null } = scope,
  ) => (await roomFixtureCall(name, args, { adapter, manifest, scope: selected })).value as Row
  const search = (
    args: Record<string, unknown> = {},
    selected: { company: string; branches: string[] | null } = scope,
  ) => value('hospitality_core.searchServices', { propertyId: 'hotel', ...args }, selected)
  try {
    for (const [id, productId, recurrence, active] of [
      ['one', 'breakfast', 'once', true],
      ['stock', 'water', 'once', true],
      ['daily', 'breakfast', 'per_night', true],
      ['request', 'breakfast', 'per_unit', true],
      ['stopped', 'breakfast', 'once', false],
    ] as const) {
      const saved = await value('hospitality_core.saveExtraLine', {
        id,
        propertyId: 'hotel',
        reservationId: 'reservation',
        productId,
        description: id === 'stopped' ? '50% off_laundry' : `Service ${id}`,
        quantity: '1',
        unitPrice: '25',
        recurrence,
        active,
        fulfillmentKind: productId === 'water' ? 'external_stock' : 'none',
      })
      assert.equal(saved.ok, true, JSON.stringify(saved))
    }
    await adapter.run(
      'UPDATE hospitality_core_stay SET "currentRoomId" = ?, "state" = ? WHERE "reservationId" = ?',
      ['101', 'checked_in', 'reservation'],
    )
    await adapter.run(
      'UPDATE hospitality_core_reservation SET "externalId" = ?, "channelRef" = ?, "state" = ? WHERE "id" = ?',
      ['OTA-SERVICE-REF', 'CHANNEL-SERVICE-REF', 'checked_in', 'reservation'],
    )
    for (const q of ['Nguyễn', 'RESERVATION', '101', 'OTA-SERVICE-REF', 'CHANNEL-SERVICE-REF']) {
      const result = await search({ q, pageSize: 2, page: 99 })
      assert.equal(result.total, 5, q)
      assert.equal(result.page, 3, q)
      assert.equal((result.rows as Row[]).length, 1)
      assert.equal(result.partial, false)
      assert.deepEqual((result.counts as Row).state, {
        all: 5,
        pending: 1,
        charged: 0,
        uncertain: 0,
        active: 4,
        inactive: 1,
        stock: 1,
        per_night: 1,
        per_unit: 1,
      })
    }
    for (const [state, id] of [
      ['pending', 'stock'],
      ['stock', 'stock'],
      ['per_night', 'daily'],
      ['per_unit', 'request'],
      ['inactive', 'stopped'],
    ]) {
      const result = await search({ q: 'Nguyễn', state })
      assert.equal(result.total, 1, state)
      assert.equal((result.rows as Row[])[0]?.id, id)
      assert.equal(((result.counts as Row).state as Row).all, 5)
    }
    assert.equal((await search({ q: '10' })).total, 0, 'room codes match whole codes')
    assert.equal((await search({ q: '%' })).total, 1, 'wildcards are literal')
    assert.equal((await search({ q: 'off_' })).total, 1)
    const stockFolio = (
      await adapter.all('SELECT "folioId" FROM hospitality_core_extra_line WHERE id = ?', ['stock'])
    )[0]!.folioId
    await adapter.run('UPDATE hospitality_core_folio SET state = ? WHERE id = ?', ['closed', stockFolio])
    assert.equal(
      (await search({ state: 'pending' })).total,
      0,
      'a closed guest bill cannot prepare more stock',
    )
    await adapter.run('UPDATE hospitality_core_folio SET state = ? WHERE id = ?', ['open', stockFolio])
    const choices = (await value('hospitality_core.lookupServiceTargets', {
      propertyId: 'hotel',
      search: '101',
    })) as unknown as Row[]
    assert.equal(choices.length, 1)
    assert.match(String(choices[0]?.id), /^stay:/)
    assert.match(String(choices[0]?.name), /Nguyễn An · 101 · /)
    await value('hospitality_core.saveRoom', {
      id: '102',
      propertyId: 'hotel',
      roomTypeId: 'deluxe',
      code: '102',
      name: '102',
    })
    await adapter.run('UPDATE hospitality_core_stay SET "currentRoomId" = ? WHERE "reservationId" = ?', [
      '102',
      'reservation',
    ])
    assert.equal((await search({ q: '101' })).total, 0, 'an old room no longer finds the stay')
    assert.equal((await search({ q: '102' })).total, 5)
    await adapter.run('UPDATE hospitality_core_property SET "branchId" = ? WHERE "id" = ?', [
      'hotel-branch',
      'hotel',
    ])
    const hidden = { company: 'acme', branches: ['other-branch'] }
    assert.equal((await search({ q: 'Nguyễn' }, hidden)).total, 0)
    assert.deepEqual(
      await value('hospitality_core.lookupServiceTargets', { propertyId: 'hotel', search: '102' }, hidden),
      [],
    )
    assert.equal((await search({ q: 'Nguyễn' }, { company: 'foreign', branches: null })).total, 0)
    assert.equal(((await search({ state: 'invented' })).query as Row).state, 'all')
  } finally {
    await adapter.close()
  }
})

test('Hospitality related service facets bound their working set and disclose incomplete counts', async () => {
  const adapter = await boot()
  try {
    const saved = (
      await call(
        'hospitality_core.saveExtraLine',
        {
          id: 'window-seed',
          propertyId: 'hotel',
          reservationId: 'reservation',
          productId: 'water',
          description: 'Window probe',
          quantity: '1',
          unitPrice: '15',
          recurrence: 'once',
          fulfillmentKind: 'external_stock',
        },
        adapter,
      )
    ).value as Row
    assert.equal(saved.ok, true)
    const original = (
      await adapter.all('SELECT * FROM hospitality_core_extra_line WHERE id = ?', ['window-seed'])
    )[0]!
    const columns = Object.keys(original)
    const sql = `INSERT INTO hospitality_core_extra_line (${columns.map((key) => `"${key}"`).join(',')}) VALUES (${columns.map(() => '?').join(',')})`
    for (let index = 0; index < 2000; index++) {
      const row: Row = { ...original, id: `window-${String(index).padStart(4, '0')}` }
      await adapter.run(
        sql,
        columns.map((key) => row[key]),
      )
    }
    const result = (
      await call(
        'hospitality_core.searchServices',
        { q: 'Window probe', state: 'pending', page: 999, pageSize: 100 },
        adapter,
      )
    ).value as Row
    assert.equal(result.partial, true)
    assert.equal(result.total, 2000)
    assert.equal(result.page, 20)
    assert.equal((result.rows as Row[]).length, 100)
    assert.equal(((result.counts as Row).state as Row).pending, 2000)
  } finally {
    await adapter.close()
  }
})

test('Hospitality service search declares incomplete related-key matches instead of silent totals', async () => {
  const adapter = await boot()
  try {
    const rows = Array.from({ length: 501 }, (_, i) => [
      `overflow-${String(i).padStart(3, '0')}`,
      'person',
      `Overflow Guest ${i}`,
      1,
    ])
    await adapter.run(
      'INSERT INTO partner_partner ("id", "kind", "name", "active") VALUES ' +
        rows.map(() => '(?, ?, ?, ?)').join(', '),
      rows.flat(),
    )
    const result = (await call('hospitality_core.searchServices', { q: 'Overflow Guest' }, adapter))
      .value as Row
    assert.equal(result.partial, true)
    assert.equal(result.total, 0)
    assert.equal((result.rows as Row[]).length, 0)
  } finally {
    await adapter.close()
  }
})
