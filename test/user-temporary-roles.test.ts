import assert from 'node:assert/strict'
import { test } from 'node:test'
import { callFn, compose, defineModule, migrateOne, sqliteAdapter } from '@ketvietlab/ketjs'
import { address, company, partner, user } from '@ketvietlab/ketsuite'
import { AUTHORIZATION_EFFECTS } from '../packages/ketsuite/src/modules/user/authorization.ts'
import { reconcileTemporaryRoles } from '../packages/ketsuite/src/modules/user/temporary-roles.ts'
import { temporaryRoleApplies } from '../packages/ketsuite/src/modules/user/temporary-role-window.ts'

const probe = defineModule({
  name: 'temporary_probe',
  depends: ['company', 'user'],
  functions: {
    read: { output: { ok: 'bool' }, handler: () => ({ ok: true }) },
    expire: {
      exposure: 'internal',
      effects: [...AUTHORIZATION_EFFECTS, 'write:user.TemporaryAssignment'],
      handler: reconcileTemporaryRoles,
    },
  },
  permissions: {
    posture: 'permission-bearing',
    owner: 'temporary_probe',
    bundles: { 'temporary_probe.view': { labels: { vi: 'Xem', en: 'View' } } },
    functions: {
      'temporary_probe.read': { owner: 'temporary_probe', risk: 'read', bundles: ['temporary_probe.view'] },
    },
    exemptions: {},
  },
})
const modules = [address, partner, company, user, probe]
const manifest = compose(modules, {
  headless: true,
  companies: true,
  roleTemplates: {
    'test.reader': { version: 1, labels: { vi: 'Tra cứu', en: 'Reader' }, bundles: ['temporary_probe.view'] },
  },
})

test('temporary roles fail closed at exact boundaries and for malformed windows', () => {
  const start = Date.UTC(2026, 9, 28, 0) + 123
  const row = {
    state: 'active',
    validFrom: new Date(start).toISOString(),
    validUntil: new Date(start + 1000).toISOString(),
  }
  assert.equal(temporaryRoleApplies(row, start - 1), false)
  assert.equal(temporaryRoleApplies(row, start), true)
  assert.equal(temporaryRoleApplies(row, start + 999), true)
  assert.equal(temporaryRoleApplies(row, start + 1000), false)
  const nativeDates = { ...row, validFrom: new Date(start), validUntil: new Date(start + 1000) }
  assert.equal(temporaryRoleApplies(nativeDates, start - 1), false)
  assert.equal(temporaryRoleApplies(nativeDates, start), true)
  assert.equal(temporaryRoleApplies(nativeDates, start + 999), true)
  assert.equal(temporaryRoleApplies(nativeDates, start + 1000), false)
  for (const change of [
    { validFrom: '' },
    { validUntil: '' },
    { validUntil: row.validFrom },
    { state: 'revoked' },
    { state: 'unknown' },
  ])
    assert.equal(temporaryRoleApplies({ ...row, ...change }, start), false)
})

test('temporary roles: scoped authority, durable replay, CAS, terminal leases and missed expiry worker', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 9, 28, 1) })
  const adapter = sqliteAdapter(':memory:')
  await adapter.open()
  t.after(() => adapter.close())
  await migrateOne(adapter, manifest)
  // Commands below use their real handlers and migrations; no permission/resolver stub.
  const run = async (
    fn: string,
    args: Record<string, unknown>,
    actor: string | null = 'root',
    branch = 'root:c',
  ) =>
    (
      await callFn(fn, args, {
        adapter,
        manifest,
        actor,
        scope: { company: 'c', companies: ['c'], branch, branches: [branch] },
      })
    ).value as { ok?: boolean; revision?: number; functions?: string[]; replayed?: boolean }
  await run('partner.savePartner', { id: 'p', name: 'Company', kind: 'company' })
  await run('company.saveCompany', { id: 'c', code: 'C', partnerId: 'p', currency: 'VND' })
  for (const id of ['root', 'staff', 'other'])
    assert.equal(
      (await run('user.createUser', { id, login: id, name: id, superuser: id === 'root' }, null)).ok,
      true,
    )
  await run('user.grantCompany', { id: 'm', userId: 'staff', companyId: 'c' })
  assert.equal(
    (
      await run('user.applyRoleTemplate', {
        roleId: 'reader',
        templateKey: 'test.reader',
        expectedRoleRevision: 0,
        expectedAuthorizationRevision: Number((await run('user.authorizationState', {})).revision),
        idempotencyKey: 'setup-role',
      })
    ).ok,
    true,
  )
  const revision = async () => Number((await run('user.authorizationState', {})).revision)
  const permitted = async () => (await run('user.permitted', { userId: 'staff' })).functions as string[]
  const grant = async (id: string, extra = {}) => ({
    id,
    userId: 'staff',
    roleId: 'reader',
    scopeKind: 'branch',
    companyId: 'c',
    branchId: 'root:c',
    validUntil: new Date(Date.now() + 60_000).toISOString(),
    expectedAuthorizationRevision: await revision(),
    idempotencyKey: id,
    reason: 'Cover the shift',
    ...extra,
  })
  const first = await grant('lease-1')
  assert.equal((await run('user.grantTemporaryRole', first)).ok, true)
  assert.ok((await permitted()).includes('temporary_probe.read'))
  assert.equal((await run('user.grantTemporaryRole', first)).replayed, true)
  assert.equal((await run('user.grantTemporaryRole', { ...first, reason: 'Tampered' })).ok, false)
  assert.equal((await run('user.grantTemporaryRole', await grant('duplicate'))).ok, false)
  assert.equal(
    (await run('user.grantTemporaryRole', await grant('foreign', { companyId: 'foreign' }))).ok,
    false,
  )
  assert.equal((await run('user.grantTemporaryRole', await grant('unauthorized'), 'other')).ok, false)
  const extend = {
    id: 'lease-1',
    expectedVersion: 1,
    expectedAuthorizationRevision: await revision(),
    idempotencyKey: 'extend-1',
    reason: 'Finish handover',
    validUntil: new Date(Date.now() + 120_000).toISOString(),
  }
  assert.equal((await run('user.extendTemporaryRole', { ...extend, expectedVersion: 0 })).ok, false)
  assert.equal((await run('user.extendTemporaryRole', extend)).ok, true)
  assert.equal((await run('user.extendTemporaryRole', extend)).replayed, true)
  assert.equal(
    (
      await run('user.extendTemporaryRole', {
        ...extend,
        idempotencyKey: 'stale',
        expectedAuthorizationRevision: await revision(),
      })
    ).ok,
    false,
  )
  t.mock.timers.tick(120_000)
  assert.ok(
    !(await permitted()).includes('temporary_probe.read'),
    'next call denies at deadline without running a worker',
  )
  assert.equal((await run('user.grantTemporaryRole', first)).replayed, true)
  assert.ok(
    !(await permitted()).includes('temporary_probe.read'),
    'an old receipt cannot restore expired authority',
  )
  assert.equal(
    (
      await run('user.extendTemporaryRole', {
        ...extend,
        expectedVersion: 2,
        expectedAuthorizationRevision: await revision(),
        idempotencyKey: 'revive',
        validUntil: new Date(Date.now() + 60_000).toISOString(),
      })
    ).ok,
    false,
  )
  const second = await grant('lease-2')
  assert.equal(
    (await run('user.grantTemporaryRole', second)).ok,
    true,
    'missed expiry is terminalized, then a new identity is granted',
  )
  const old = (await adapter.all('SELECT * FROM user_temporary_assignment WHERE id = ?', ['lease-1']))[0]
  assert.equal(old.state, 'expired')
  const revoke = {
    id: 'lease-2',
    expectedVersion: 1,
    expectedAuthorizationRevision: await revision(),
    idempotencyKey: 'revoke-2',
    reason: 'Shift ended',
  }
  assert.equal((await run('user.revokeTemporaryRole', revoke)).ok, true)
  assert.equal((await run('user.revokeTemporaryRole', revoke)).replayed, true)
  assert.ok(!(await permitted()).includes('temporary_probe.read'))
  assert.equal(
    (
      await run('user.extendTemporaryRole', {
        ...extend,
        id: 'lease-2',
        expectedVersion: 2,
        expectedAuthorizationRevision: await revision(),
        idempotencyKey: 'revive-revoked',
        validUntil: new Date(Date.now() + 600_000).toISOString(),
      })
    ).ok,
    false,
  )
  assert.equal(
    (
      await run(
        'user.grantTemporaryRole',
        await grant('lease-3', { validFrom: new Date(Date.now() + 30_000).toISOString() }),
      )
    ).ok,
    true,
  )
  assert.ok(!(await permitted()).includes('temporary_probe.read'), 'future lease grants nothing early')
  t.mock.timers.tick(30_000)
  assert.ok((await permitted()).includes('temporary_probe.read'))
  // Another selected branch never receives a branch-scoped role.
  assert.ok(
    !((await run('user.permitted', { userId: 'staff' }, 'root', 'different')).functions ?? []).includes(
      'temporary_probe.read',
    ),
  )
  t.mock.timers.tick(30_000)
  await run('temporary_probe.expire', {}, 'system:temporary-role-expiry')
  await run('temporary_probe.expire', {}, 'system:temporary-role-expiry')
  const audit = await adapter.all(
    'SELECT * FROM user_security_audit WHERE "targetKind" = \'temporary-assignment\'',
  )
  assert.equal(audit.filter((row) => row.event === 'authorization.temporary.created').length, 3)
  assert.equal(audit.filter((row) => row.event === 'authorization.temporary.extended').length, 1)
  assert.equal(audit.filter((row) => row.event === 'authorization.temporary.revoked').length, 1)
  assert.equal(audit.filter((row) => row.event === 'authorization.temporary.expired').length, 2)
  assert.ok(audit.every((row) => row.actorKey && row.reason && row.scopeKey === 'branch:c:root:c'))
  assert.ok(!(await permitted()).includes('temporary_probe.read'))
  assert.equal(
    (await run('user.assignRole', { id: 'permanent', userId: 'staff', roleId: 'reader' })).ok,
    true,
  )
  assert.equal((await run('user.grantTemporaryRole', await grant('lease-4'))).ok, true)
  t.mock.timers.tick(60_000)
  assert.ok(
    (await permitted()).includes('temporary_probe.read'),
    'expiry leaves independently granted permanent access',
  )
})
