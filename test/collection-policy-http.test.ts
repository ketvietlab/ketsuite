import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Row } from '@ketvietlab/ketjs'
import { boot } from './fixtures/sale/commerce.ts'
import { seed } from './fixtures/stock/delivery.ts'

for (const mode of ['carrier', 'advance', 'staff']) {
  test(`COD settings: company default ${mode} selects new shipment mode without changing its amount`, async (t) => {
    const r = await seed(t)
    await r.save('stock.saveCarrier', { id: 'ghn', codModes: ['carrier', 'advance', 'staff'] })
    const policy = await r.save('sale.saveCollectionPolicy', { codMode: mode, expectedRevision: 0 })
    await r.save('stock.createShipment', { id: 'parcel', pickingId: 'order:delivery' })
    assert.equal((await r.shipment()).codMode, mode)
    assert.equal((await r.shipment()).cod, '300000')
    const changed = await r.save('sale.saveCollectionPolicy', {
      codMode: mode === 'carrier' ? 'staff' : 'carrier',
      expectedRevision: policy.revision,
    })
    assert.equal(changed.revision, 2)
    assert.equal((await r.shipment()).codMode, mode)
    assert.equal((await r.shipment()).cod, '300000')
    assert.equal(
      (await r.call('sale.saveCollectionPolicy', { codMode: mode, expectedRevision: 1 })).ok,
      false,
    )
    assert.equal(((await r.call('sale.getCollectionChoices', {})).policy as Row).revision, 2)
  })
}

test('COD settings: unsupported company default falls back to first carrier mode', async (t) => {
  const r = await seed(t)
  await r.save('sale.saveCollectionPolicy', { codMode: 'staff', expectedRevision: 0 })
  await r.save('stock.saveCarrier', { id: 'ghn', codModes: ['advance', 'carrier'] })
  await r.save('stock.createShipment', { id: 'parcel', pickingId: 'order:delivery' })
  assert.equal((await r.shipment()).codMode, 'advance')
  assert.equal((await r.shipment()).cod, '300000')
})

test('COD settings: company policies are isolated and separate tenant stores do not share defaults', async (t) => {
  const r = await boot(t)
  await r.save('sale.saveCollectionPolicy', { codMode: 'advance', expectedRevision: 0 })
  await r.save('stock.saveCarrier', {
    id: 'private-carrier',
    name: 'Private carrier',
    code: 'PRIVATE',
    baseFee: '0',
    extraKgFee: '0',
    codFeeRate: '0',
    codModes: ['advance'],
  })
  await r.fixture('user.createUser', {
    id: 'other-owner',
    login: 'other-owner',
    password: 'test-password',
    name: 'Other',
    defaultCompanyId: 'other',
    superuser: true,
  })
  await r.fixture('user.grantCompany', {
    id: 'other-owner-company',
    userId: 'other-owner',
    companyId: 'other',
  })
  const other = r.app.client.anonymous()
  await other.login({ login: 'other-owner', password: 'test-password' })
  const choices = async () => (await other.call<Row>('sale.getCollectionChoices', {})).value.policy as Row
  assert.equal((await choices()).codMode, 'carrier')
  const cross = (await other.call<Row>('stock.saveCarrier', { id: 'private-carrier', codModes: ['staff'] }))
    .value
  assert.equal(cross.ok, false)
  const carrier = await r.call('stock.getCarrier', { id: 'private-carrier' })
  assert.deepEqual(carrier.codModes, ['advance'])
  assert.equal(
    (await other.call<Row>('sale.saveCollectionPolicy', { codMode: 'staff', expectedRevision: 0 })).value.ok,
    true,
  )
  assert.equal((await choices()).codMode, 'staff')
  assert.equal(((await r.call('sale.getCollectionChoices', {})).policy as Row).codMode, 'advance')
  // Separate deployment fixtures own separate tenant databases, also on PostgreSQL.
  const second = await boot(t)
  assert.equal(((await second.call('sale.getCollectionChoices', {})).policy as Row).codMode, 'carrier')
  await second.save('sale.saveCollectionPolicy', { codMode: 'carrier', expectedRevision: 0 })
  assert.equal(((await r.call('sale.getCollectionChoices', {})).policy as Row).codMode, 'advance')
})

test('COD settings: HTTP forms require read plus write and mode permission does not grant amount editing', async (t) => {
  const r = await boot(t)
  await r.save('stock.saveCarrier', {
    id: 'http-carrier',
    name: 'HTTP carrier',
    code: 'HTTP',
    baseFee: '0',
    extraKgFee: '0',
    codFeeRate: '0',
  })
  for (const [id, permissions] of [
    ['none', []],
    ['read', ['sale.getCollectionChoices']],
    ['write', ['sale.saveCollectionPolicy']],
    ['policy', ['sale.getCollectionChoices', 'sale.saveCollectionPolicy']],
    ['carrier', ['sale.getCollectionChoices', 'stock.saveCarrier']],
    ['mode', ['stock.changeShipmentCodMode']],
    ['amount', ['stock.saveShipment']],
  ] as const) {
    await r.fixture('user.saveRole', { id, name: id })
    await r.fixture('user.createUser', {
      id,
      login: id,
      password: 'test-password',
      name: id,
      defaultCompanyId: 'acme',
    })
    await r.fixture('user.grantCompany', { id: `${id}-company`, userId: id, companyId: 'acme' })
    await r.fixture('user.assignRole', { id: `${id}-role`, userId: id, roleId: id })
    for (const fnKey of permissions)
      await r.fixture('user.grantFunction', { id: `${id}:${fnKey}`, roleId: id, fnKey })
    const client = r.app.client.anonymous()
    await client.login({ login: id, password: 'test-password' })
    for (const [action, permitted] of [
      ['codPolicy', id === 'policy'],
      ['carrierModes', id === 'carrier'],
    ] as const) {
      const response = await client.get(`/admin/sales/collections/${action}?lang=en`)
      assert.equal(response.status, permitted ? 200 : 403, `${id}/${action}`)
      const posted = await client
        .with({ followRedirects: false })
        .post(
          `/admin/sales/collections/${action}?lang=en`,
          new URLSearchParams(
            action === 'codPolicy'
              ? { codMode: 'advance', expectedRevision: '0' }
              : { carrierId: 'http-carrier', codModes: 'carrier,staff' },
          ),
        )
      assert.equal(posted.status, permitted ? 303 : 403, `${id}/${action}/POST`)
      if (permitted && action === 'codPolicy')
        assert.equal(((await r.call('sale.getCollectionChoices', {})).policy as Row).codMode, 'advance')
      if (permitted && action === 'carrierModes')
        assert.deepEqual((await r.call('stock.getCarrier', { id: 'http-carrier' })).codModes, [
          'carrier',
          'staff',
        ])
    }
    if (id === 'mode')
      await assert.rejects(
        client.call('stock.saveShipment', { id: 'absent', cod: '1' }),
        (err: unknown) => (err as { status: number }).status === 403,
      )
    if (id === 'amount')
      await assert.rejects(
        client.call('stock.changeShipmentCodMode', { id: 'absent', codMode: 'staff' }),
        (err: unknown) => (err as { status: number }).status === 403,
      )
  }
})
