import assert from 'node:assert/strict'
import { test } from 'node:test'
import { seed } from './fixtures/stock/delivery.ts'

test('shipment recipient is copied, validated atomically and frozen when booked without changing source records', async (t) => {
  const r = await seed(t)
  r.done(await r.make())
  const initial = await r.shipment()
  assert.equal(initial.recipientName, 'Buyer')
  assert.equal(initial.recipientPhone, '+84901234567')
  assert.equal(initial.recipientCommune, '70101063')
  assert.equal(initial.recipientStreet, '12 Test Street')
  const customer = await r.call('partner.getPartner', { id: 'buyer' })
  const order = await r.call('sale.getOrder', { id: 'order' })
  for (const [field, value] of [
    ['recipientName', ''],
    ['recipientName', 'a'.repeat(121)],
    ['recipientPhone', 'abc'],
    ['recipientPhone', '12345678'],
    ['recipientPhone', '1'.repeat(16)],
    ['recipientProvince', 'no'],
    ['recipientCommune', '10101003'],
    ['recipientStreet', ''],
    ['recipientStreet', 'a'.repeat(201)],
  ]) {
    const result = await r.call('stock.saveShipment', { id: 'parcel', [field!]: value })
    assert.deepEqual(r.refusal(result), [field, `stock.error.${field}`])
    assert.deepEqual(await r.shipment(), initial)
  }
  await r.save('stock.saveShipment', {
    id: 'parcel',
    recipientName: 'Receiver',
    recipientPhone: '0987654321',
    recipientStreet: '99 Other Street',
  })
  await r.save('stock.bookShipment', { id: 'parcel' })
  assert.equal((await r.shipment()).recipientName, 'Receiver')
  assert.deepEqual(
    r.refusal(await r.call('stock.saveShipment', { id: 'parcel', recipientName: 'Changed' })),
    ['id', 'stock.error.shipmentState'],
  )
  assert.deepEqual(await r.call('partner.getPartner', { id: 'buyer' }), customer)
  assert.deepEqual(await r.call('sale.getOrder', { id: 'order' }), order)
})
