// A partner created from a relation picker takes the role the picker stands for, and only a caller
// who may assign roles on the partner form can have one assigned this way.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Row } from '@ketvietlab/ketjs'
import { boot } from './fixtures/sale/commerce.ts'

const rolesOf = async (r: Awaited<ReturnType<typeof boot>>, id: string) =>
  (((await r.call('partner.getPartner', { id })).roles ?? []) as Array<string | Row>)
    .map((role) => (typeof role === 'string' ? role : String(role.role)))
    .sort()

test('a picker creates the partner with the role of its context', async (t) => {
  const r = await boot(t)
  const create = (id: string, role: string) =>
    r.call('partner.createPartnerInRole', { id, kind: 'company', name: id, role })
  assert.equal((await create('client', 'customer')).ok, true)
  assert.equal((await create('vendor', 'supplier')).ok, true)
  assert.deepEqual(await rolesOf(r, 'client'), ['customer'])
  assert.deepEqual(await rolesOf(r, 'vendor'), ['supplier'])
  const listed = (await r.call('partner.listPartners', { role: 'customer' })) as unknown as Row[]
  assert.ok(listed.some((row) => row.id === 'client'))
  assert.ok(!listed.some((row) => row.id === 'vendor'))

  // A retry of the same request changes nothing; it cannot add a role to a partner that exists.
  assert.equal((await create('client', 'supplier')).ok, true)
  assert.deepEqual(await rolesOf(r, 'client'), ['customer'])

  // A partner left without a role by an interrupted attempt is completed by the retry.
  await r.call('partner.savePartner', { id: 'half', kind: 'company', name: 'Half' })
  assert.deepEqual(await rolesOf(r, 'half'), [])
  assert.equal((await create('half', 'customer')).ok, true)
  assert.deepEqual(await rolesOf(r, 'half'), ['customer'])

  // The role is whatever the server knows, never a free value from the client.
  const bad = await r.call('partner.createPartnerInRole', {
    id: 'odd',
    kind: 'company',
    name: 'Odd',
    role: 'admin',
  })
  assert.equal(bad.ok, false)
  assert.equal(await r.call('partner.getPartner', { id: 'odd' }), null)
})

test('a caller without the right to assign roles is refused', async (t) => {
  const r = await boot(t)
  await r.fixture('user.saveRole', { id: 'reader', name: 'Reader' })
  await r.fixture('user.grantFunction', {
    id: 'reader:list',
    roleId: 'reader',
    fnKey: 'partner.listPartners',
  })
  await r.fixture('user.createUser', {
    id: 'reader',
    login: 'reader',
    password: 'test-password',
    name: 'Reader',
    defaultCompanyId: 'acme',
  })
  await r.fixture('user.grantCompany', { id: 'reader-company', userId: 'reader', companyId: 'acme' })
  await r.fixture('user.assignRole', { id: 'reader-role', userId: 'reader', roleId: 'reader' })
  const reader = r.app.client.anonymous()
  await reader.login({ login: 'reader', password: 'test-password' })
  const response = await reader.request('/_ket/fn/partner.createPartnerInRole', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'sneaky', kind: 'company', name: 'Sneaky', role: 'supplier' }),
  })
  assert.equal(response.status, 403)
  assert.equal(await r.call('partner.getPartner', { id: 'sneaky' }), null)
})
