import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { callFn, compose, migrateOne, sqliteAdapter } from '@ketvietlab/ketjs'
import { company, oauth, partner, user } from '@ketvietlab/ketsuite'
import { address } from '@ketvietlab/ketsuite'

const modules = [address, partner, company, user, oauth]

test('brokered providers use the broker callback and cannot auto-provision an operator', async () => {
  const h = await boot()
  try {
    const values = {
      id: 'broker',
      code: 'broker',
      name: 'Broker',
      protocol: 'oidc-broker',
      issuer: 'https://identity.example.test',
      clientId: 'broker-client',
      clientAuthMethod: 'none',
      redirectUri: 'https://login.example.test/api/auth/callback',
      autoProvision: false,
    }
    assert.equal((await h.call('oauth.saveProvider', values)).ok, true)
    assert.equal((await h.call('oauth.saveProvider', { ...values, autoProvision: true })).ok, false)
    assert.equal(
      (await h.call('oauth.saveProvider', { ...values, redirectUri: 'https://login.example.test/other' })).ok,
      false,
    )
  } finally {
    await h.adapter.close()
  }
})

const boot = async () => {
  const manifest = compose(modules, { companies: true })
  const adapter = sqliteAdapter()
  await adapter.open()
  await migrateOne(adapter, manifest)
  const call = <T = Record<string, unknown>>(name: string, input: Record<string, unknown>, actor?: string) =>
    callFn(name, input, {
      adapter,
      manifest,
      actor,
      scope: { company: 'acme', companies: ['acme'], branch: 'root:acme', branches: ['root:acme'] },
    }).then((result) => result.value as T)
  await call('partner.savePartner', { id: 'acme:partner', kind: 'company', name: 'ACME' })
  await call('company.saveCompany', {
    id: 'acme',
    code: 'ACME',
    partnerId: 'acme:partner',
    currency: 'VND',
  })
  await call('user.createUser', {
    id: 'admin',
    login: 'admin',
    password: 'correct horse',
    name: 'Admin',
    superuser: true,
  })
  await call('user.grantCompany', { id: 'admin:acme', userId: 'admin', companyId: 'acme' })
  return { adapter, manifest, call }
}

const providerInput = {
  id: 'provider-main',
  code: 'main',
  name: 'Identity Cloud',
  protocol: 'oidc',
  issuer: 'https://identity.example.test',
  clientId: 'ket-client',
  clientAuthMethod: 'none',
  scopes: 'openid profile email',
  redirectUri: 'https://suite.example.test/auth/oauth/main/callback',
  allowedAlgorithms: 'RS256',
  allowLinking: true,
  autoProvision: false,
  requireVerifiedEmail: true,
  active: true,
}

const discovery = {
  issuer: 'https://identity.example.test',
  authorizationEndpoint: 'https://identity.example.test/oauth/v2/authorize',
  tokenEndpoint: 'https://identity.example.test/oauth/v2/token',
  jwksUri: 'https://identity.example.test/oauth/v2/keys',
}

test('oauth domain: provider configuration is unique, normalized and never stores a client secret', async () => {
  const runtime = await boot()
  try {
    assert.equal((await runtime.call<{ ok: boolean }>('oauth.saveProvider', providerInput, 'admin')).ok, true)
    const duplicate = await runtime.call<{ ok: boolean; errors: unknown }>(
      'oauth.saveProvider',
      { ...providerInput, id: 'provider-other', code: 'other' },
      'admin',
    )
    assert.equal(duplicate.ok, false)
    assert.match(JSON.stringify(duplicate.errors), /oauth\.error\.issuerClientUnique/)
    const row = (await runtime.adapter.all('SELECT * FROM oauth_provider', []))[0]!
    assert.equal(row.code, 'main')
    assert.equal(Object.hasOwn(row, 'clientSecret'), false)
  } finally {
    await runtime.adapter.close()
  }
})

test('oauth domain: state is digest-only and transaction claim is single-use under concurrency', async () => {
  const runtime = await boot()
  try {
    await runtime.call('oauth.saveProvider', providerInput, 'admin')
    const started = await runtime.call<{ ok: boolean; state: string; nonce: string; codeVerifier: string }>(
      'oauth.beginTransaction',
      { providerId: 'provider-main', mode: 'login', returnTo: '/admin/product/templates', discovery },
    )
    assert.equal(started.ok, true)
    const row = (await runtime.adapter.all('SELECT * FROM oauth_transaction', []))[0]!
    assert.notEqual(row.stateDigest, started.state)
    assert.notEqual(row.nonceDigest, started.nonce)
    assert.equal(row.codeVerifier, started.codeVerifier)
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        runtime.call<{ ok: boolean }>('oauth.claimTransaction', {
          providerId: 'provider-main',
          state: started.state,
        }),
      ),
    )
    assert.equal(results.filter((result) => result.ok).length, 1)
  } finally {
    await runtime.adapter.close()
  }
})

test('oauth domain: verified subject links to a local user and cannot be stolen concurrently', async () => {
  const runtime = await boot()
  try {
    await runtime.call('oauth.saveProvider', providerInput, 'admin')
    await runtime.call('user.createUser', {
      id: 'operator',
      login: 'operator',
      password: 'operator password',
      name: 'Operator',
    })
    await runtime.call('user.grantCompany', { id: 'operator:acme', userId: 'operator', companyId: 'acme' })
    const linked = await runtime.call<{ ok: boolean }>(
      'oauth.linkIdentity',
      {
        id: 'identity-main-42',
        providerId: 'provider-main',
        userId: 'operator',
        subject: 'subject-42',
        email: 'operator@example.test',
      },
      'admin',
    )
    assert.equal(linked.ok, true)
    const provider = await runtime.call<Record<string, unknown>>(
      'oauth.getProvider',
      { id: 'provider-main' },
      'admin',
    )
    const session = await runtime.call<{ ok: boolean; userId: string; companies: string[] }>(
      'oauth.resolveLogin',
      {
        providerId: 'provider-main',
        providerUpdatedAt: provider.updatedAt,
        mode: 'login',
        issuer: provider.issuer,
        subject: 'subject-42',
        email: 'operator@example.test',
        emailVerified: true,
      },
    )
    assert.equal(session.ok, true)
    assert.equal(session.userId, 'operator')
    assert.deepEqual(session.companies, ['acme'])
    const mine = await runtime.call<unknown[]>('oauth.myIdentities', {}, 'operator')
    assert.equal(mine.length, 1)
    assert.doesNotMatch(JSON.stringify(mine), /passwordHash|operator password/)
    const auditRows = await runtime.adapter.all(
      `SELECT metadata FROM user_security_audit WHERE event LIKE 'oauth.%'`,
      [],
    )
    assert.doesNotMatch(JSON.stringify(auditRows), /subject-42|operator password/)

    const stolen = await runtime.call<{ ok: boolean; errors: unknown }>(
      'oauth.linkIdentity',
      {
        id: 'identity-stolen',
        providerId: 'provider-main',
        userId: 'admin',
        subject: 'subject-42',
      },
      'admin',
    )
    assert.equal(stolen.ok, false)
    assert.match(JSON.stringify(stolen.errors), /oauth\.error\.identityConflict/)
  } finally {
    await runtime.adapter.close()
  }
})

test('oauth domain: auto-provision creates a scoped non-superuser only from verified email', async () => {
  const runtime = await boot()
  try {
    await runtime.call(
      'oauth.saveProvider',
      { ...providerInput, autoProvision: true, defaultCompanyId: 'acme' },
      'admin',
    )
    const provider = await runtime.call<Record<string, unknown>>(
      'oauth.getProvider',
      { id: 'provider-main' },
      'admin',
    )
    const rejected = await runtime.call<{ ok: boolean; errors: unknown }>('oauth.resolveLogin', {
      providerId: 'provider-main',
      providerUpdatedAt: provider.updatedAt,
      mode: 'login',
      issuer: provider.issuer,
      subject: 'unverified',
      email: 'unverified@example.test',
      emailVerified: false,
    })
    assert.equal(rejected.ok, false)
    assert.match(JSON.stringify(rejected.errors), /oauth\.error\.verifiedEmailRequired/)

    const created = await runtime.call<{ ok: boolean; userId: string; defaultCompanyId: string }>(
      'oauth.resolveLogin',
      {
        providerId: 'provider-main',
        providerUpdatedAt: provider.updatedAt,
        mode: 'login',
        issuer: provider.issuer,
        subject: 'new-subject',
        email: 'new.operator@example.test',
        emailVerified: true,
        displayName: 'New Operator',
        preferredUsername: 'new.operator',
      },
    )
    assert.equal(created.ok, true)
    assert.equal(created.defaultCompanyId, 'acme')
    const userRow = (await runtime.adapter.all('SELECT * FROM user_user WHERE id = ?', [created.userId]))[0]!
    assert.equal(Boolean(userRow.superuser), false)
    assert.equal(userRow.passwordHash, null)
    assert.equal(userRow.accessKind, 'internal')

    await runtime.call(
      'oauth.linkIdentity',
      {
        id: 'identity-second',
        providerId: 'provider-main',
        userId: created.userId,
        subject: 'second-subject',
      },
      'admin',
    )
    const firstUnlink = await runtime.call<{ ok: boolean }>(
      'oauth.unlinkIdentity',
      { id: 'identity-second' },
      'admin',
    )
    assert.equal(firstUnlink.ok, true)
    const identityId = `oauth:main:${createHash('sha256')
      .update(`${provider.issuer}\nnew-subject`)
      .digest('hex')}`
    const finalUnlink = await runtime.call<{ ok: boolean; errors: unknown }>(
      'oauth.unlinkIdentity',
      { id: identityId },
      'admin',
    )
    assert.equal(finalUnlink.ok, false)
    assert.match(JSON.stringify(finalUnlink.errors), /oauth\.error\.lastLoginMethod/)
  } finally {
    await runtime.adapter.close()
  }
})

test('oauth domain: accounts a provider created follow its profile; linked accounts keep theirs', async () => {
  const runtime = await boot()
  try {
    await runtime.call(
      'oauth.saveProvider',
      { ...providerInput, autoProvision: true, defaultCompanyId: 'acme' },
      'admin',
    )
    const provider = await runtime.call<Record<string, unknown>>(
      'oauth.getProvider',
      { id: 'provider-main' },
      'admin',
    )
    const login = (subject: string, extra: Record<string, unknown>) =>
      runtime.call<{ ok: boolean; userId: string }>('oauth.resolveLogin', {
        providerId: 'provider-main',
        providerUpdatedAt: provider.updatedAt,
        mode: 'login',
        issuer: provider.issuer,
        subject,
        ...extra,
      })
    const userOf = async (id: string) => ({
      ...(await runtime.adapter.all('SELECT name, email FROM user_user WHERE id = ?', [id]))[0],
    })

    const created = await login('owned', {
      email: 'first@example.test',
      emailVerified: true,
      displayName: 'First Name',
    })
    assert.equal(created.ok, true)
    assert.deepEqual(await userOf(created.userId), { name: 'First Name', email: 'first@example.test' })

    assert.equal(
      (
        await login('owned', {
          email: 'second@example.test',
          emailVerified: true,
          displayName: 'Second Name',
        })
      ).ok,
      true,
    )
    assert.deepEqual(await userOf(created.userId), { name: 'Second Name', email: 'second@example.test' })

    // An unverified address never replaces the verified one; a missing name keeps the last one.
    assert.equal((await login('owned', { email: 'unverified@example.test', emailVerified: false })).ok, true)
    assert.deepEqual(await userOf(created.userId), { name: 'Second Name', email: 'second@example.test' })

    // A passwordless account an administrator created and linked is still the administrator's.
    await runtime.call('user.createUser', {
      id: 'operator',
      login: 'operator',
      name: 'Operator',
      email: 'operator@example.test',
    })
    await runtime.call('user.grantCompany', { id: 'operator:acme', userId: 'operator', companyId: 'acme' })
    await runtime.call(
      'oauth.linkIdentity',
      { id: 'identity-operator', providerId: 'provider-main', userId: 'operator', subject: 'linked' },
      'admin',
    )
    assert.equal(
      (await login('linked', { email: 'other@example.test', emailVerified: true, displayName: 'Other' })).ok,
      true,
    )
    assert.deepEqual(await userOf('operator'), { name: 'Operator', email: 'operator@example.test' })
  } finally {
    await runtime.adapter.close()
  }
})

test('oauth domain: first sign-in seeds language and time zone; a local rename lasts until the provider renames', async () => {
  const runtime = await boot()
  try {
    await runtime.call(
      'oauth.saveProvider',
      { ...providerInput, autoProvision: true, defaultCompanyId: 'acme' },
      'admin',
    )
    const provider = await runtime.call<Record<string, unknown>>(
      'oauth.getProvider',
      { id: 'provider-main' },
      'admin',
    )
    const login = (subject: string, extra: Record<string, unknown>) =>
      runtime.call<{ ok: boolean; userId: string }>('oauth.resolveLogin', {
        providerId: 'provider-main',
        providerUpdatedAt: provider.updatedAt,
        mode: 'login',
        issuer: provider.issuer,
        subject,
        email: `${subject}@example.test`,
        ...extra,
      })
    const userOf = async (id: string) => ({
      ...(await runtime.adapter.all('SELECT name, lang, timezone FROM user_user WHERE id = ?', [id]))[0],
    })
    const verifiedOf = async (subject: string) =>
      (
        await runtime.adapter.all('SELECT "emailVerified" FROM oauth_external_identity WHERE subject = ?', [
          subject,
        ])
      )[0]?.emailVerified

    // A regional locale maps to the deployment's language; a known zone is kept.
    const seeded = await login('seeded', {
      emailVerified: true,
      displayName: 'Seeded',
      locale: 'en-GB',
      zoneinfo: 'Asia/Ho_Chi_Minh',
    })
    assert.equal(seeded.ok, true)
    assert.deepEqual(await userOf(seeded.userId), {
      name: 'Seeded',
      lang: 'en',
      timezone: 'Asia/Ho_Chi_Minh',
    })
    assert.equal(Boolean(await verifiedOf('seeded')), true)

    // A language the deployment does not speak and an unknown zone are left empty, never guessed.
    const unknown = await login('unknown', {
      emailVerified: true,
      displayName: 'Unknown',
      locale: 'xx-YY',
      zoneinfo: 'Mars/Olympus',
    })
    assert.deepEqual(await userOf(unknown.userId), { name: 'Unknown', lang: null, timezone: null })

    // The person renames themselves in KetSuite: the same provider name on the next sign-in keeps it.
    await runtime.adapter.run('UPDATE user_user SET name = ? WHERE id = ?', ['Chosen Name', seeded.userId])
    assert.equal((await login('seeded', { emailVerified: true, displayName: 'Seeded' })).ok, true)
    assert.equal((await userOf(seeded.userId)).name, 'Chosen Name')
    // A later sign-in reports the address unverified: the identity records it, the user keeps its email.
    assert.equal((await login('seeded', { emailVerified: false, displayName: 'Seeded' })).ok, true)
    assert.equal(Boolean(await verifiedOf('seeded')), false)
    // A name that changed at the provider wins again.
    assert.equal((await login('seeded', { emailVerified: true, displayName: 'Renamed Upstream' })).ok, true)
    assert.equal((await userOf(seeded.userId)).name, 'Renamed Upstream')
    // Language and time zone are seeded once: a later sign-in with other claims leaves them alone.
    assert.equal(
      (
        await login('seeded', {
          emailVerified: true,
          displayName: 'Renamed Upstream',
          locale: 'vi',
          zoneinfo: 'Europe/Paris',
        })
      ).ok,
      true,
    )
    assert.deepEqual(await userOf(seeded.userId), {
      name: 'Renamed Upstream',
      lang: 'en',
      timezone: 'Asia/Ho_Chi_Minh',
    })

    // An identity stored before the provider's name was kept has nothing to compare with: the claim wins.
    const legacy = await login('legacy', { emailVerified: true, displayName: 'Legacy' })
    await runtime.adapter.run('UPDATE oauth_external_identity SET "displayName" = NULL WHERE subject = ?', [
      'legacy',
    ])
    await runtime.adapter.run('UPDATE user_user SET name = ? WHERE id = ?', ['Stale Local', legacy.userId])
    assert.equal((await login('legacy', { emailVerified: true, displayName: 'From Claim' })).ok, true)
    assert.equal((await userOf(legacy.userId)).name, 'From Claim')
  } finally {
    await runtime.adapter.close()
  }
})
