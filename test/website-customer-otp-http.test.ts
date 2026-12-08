import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defineModule } from '@ketvietlab/ketjs'
import type { Row } from '@ketvietlab/ketjs'
import { bootWebsiteStudio } from './fixtures/website-studio.ts'

const API = '/api/customer/v1'
const json = (body: unknown, headers: Record<string, string> = {}) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
})

/** The delivery channel a deployment brings, here a box the test reads codes out of. */
const outbox: Row[] = []
let refuse = false
let unreachable = false
const fakeOtpChannel = defineModule({
  name: 'test_customer_otp',
  version: '0.0.0',
  depends: ['website', 'channel_api'],
  functions: {
    sendCustomerOtp: {
      anonymous: true,
      exposure: 'internal',
      input: {
        realmId: 'id',
        siteId: 'id?',
        phone: 'text',
        code: 'text',
        purpose: 'text',
        expiresAt: 'datetime?',
      },
      output: { sent: 'bool', reason: 'text?' },
      effects: [],
      handler: async (_ctx, args) => {
        if (unreachable) return { sent: false, reason: 'recipientUnreachable' }
        if (refuse) return { sent: false }
        outbox.push({ ...args })
        return { sent: true }
      },
    },
  },
})

/** Site A served on the test host, with the fake channel composed and classified. */
const bootOtpSite = async () => {
  const booted = await bootWebsiteStudio(undefined, {
    deployment: 'commerce',
    modules: [fakeOtpChannel],
    permissions: {
      test_customer_otp: {
        posture: 'internal/headless',
        owner: 'test_customer_otp',
        bundles: {},
        functions: {},
        exemptions: {
          'test_customer_otp.sendCustomerOtp': {
            reason: 'internal-route',
            authority: 'channel_api.customer-otp',
          },
        },
      },
    },
  })
  const { fixture } = booted
  await fixture('website.saveDomain', {
    id: 'otp-domain',
    siteId: 'site-a',
    host: '127.0.0.1',
    primary: true,
  })
  const home = (await fixture('website.getEntry', { id: 'page-site-a' })).entry as Row
  await fixture('website.publishEntry', { id: 'page-site-a', expectedRevisionId: home.revisionId })
  return booted
}

/**
 * A visitor who types a phone number is told what comes next; a new number gets a code, answers
 * it, and opens an account with a name and a password; a known one signs in with its password or
 * a code. Codes work once, lapse, take a handful of wrong answers, and are metered per number and
 * per sender — and never appear in an answer or a log.
 */
test('Customer phone sign-in by code: check, request, verify, complete, and the limits', async (t) => {
  const printed: string[] = []
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    const original = console[method]
    console[method] = (...args: unknown[]) => {
      printed.push(args.map(String).join(' '))
      original(...args)
    }
    t.after(() => {
      console[method] = original
    })
  }
  const { app, fixture } = await bootOtpSite()
  t.after(() => app.close())
  await fixture('partner.savePartner', { id: 'cuc', kind: 'person', name: 'Chị Cúc', phone: '0708580468' })
  await fixture('website.issueCustomerAccess', {
    siteId: 'site-a',
    partnerId: 'cuc',
    phone: '0708580468',
    password: 'cuc-123456',
  })
  // A customer the shop already knows by phone, who has never signed in.
  await fixture('partner.savePartner', { id: 'lan', kind: 'person', name: 'Chị Lan', phone: '0912 345 678' })

  const visitor = app.client.anonymous()
  const answers: string[] = []
  const call = async (path: string, body: unknown, headers: Record<string, string> = {}) => {
    const response = await visitor.request(`${API}/${path}`, json(body, headers))
    const text = await response.text()
    answers.push(text)
    return { status: response.status, body: (text ? JSON.parse(text) : {}) as { data?: Row; error?: Row } }
  }
  const lastCode = () => String(outbox.at(-1)?.code)

  // What comes next for a number.
  const known = await call('auth/phone/check', { phone: '0708 580 468' })
  assert.equal(known.status, 200)
  assert.deepEqual(known.body.data, { phone: '+84708580468', nextStep: 'password' })
  const fresh = await call('auth/phone/check', { phone: '0912345678' })
  assert.deepEqual(fresh.body.data, { phone: '+84912345678', nextStep: 'otp' })
  assert.equal((await call('auth/phone/check', { phone: '12' })).status, 422)
  assert.equal(
    (await call('auth/phone/check', { phone: '0912345678' }, { origin: 'https://khac.example' })).status,
    403,
  )

  // A new number: the code goes to the channel, not into the answer.
  const asked = await call('auth/otp/request', { phone: '0912345678' })
  assert.equal(asked.status, 202)
  assert.equal(asked.body.data?.accepted, true)
  assert.equal(outbox.length, 1)
  assert.equal(outbox[0]!.phone, '+84912345678')
  assert.equal(outbox[0]!.purpose, 'signup')
  assert.match(lastCode(), /^\d{6}$/)

  const wrongCode = lastCode() === '000000' ? '111111' : '000000'
  const wrong = await call('auth/session/otp/verify', { phone: '0912345678', code: wrongCode })
  assert.equal(wrong.status, 401)
  assert.equal(wrong.body.error?.messageKey, 'website.customer.error.otpInvalid')
  const verified = await call('auth/session/otp/verify', { phone: '0912345678', code: lastCode() })
  assert.equal(verified.status, 200)
  assert.equal(verified.body.data?.nextStep, 'complete')
  const verificationToken = String(verified.body.data?.verificationToken)
  assert.ok(verificationToken.length >= 32)
  // Spent by its first right answer.
  const again = await call('auth/session/otp/verify', { phone: '0912345678', code: lastCode() })
  assert.equal(again.status, 401)
  assert.equal(again.body.error?.messageKey, 'website.customer.error.otpExpired')

  assert.equal(
    (
      await call('auth/session/otp/complete', {
        verificationToken: 'not-a-token',
        displayName: 'Lan',
        password: 'lan-123456',
      })
    ).status,
    422,
  )
  const opened = await call('auth/session/otp/complete', {
    verificationToken,
    displayName: 'Nguyễn Thị Lan',
    password: 'lan-123456',
  })
  assert.equal(opened.status, 201)
  assert.equal((opened.body.data?.customer as Row | undefined)?.displayName, 'Nguyễn Thị Lan')
  assert.equal((opened.body.data?.customer as Row | undefined)?.phone, '+84912345678')
  const csrf = String(opened.body.data?.csrfToken)
  // The account joined the partner on file for the number instead of making a second one.
  const joined = (await fixture('website.customerAccessForSite', {
    siteId: 'site-a',
    partnerId: 'lan',
  })) as Row
  assert.equal((joined.account as Row)?.displayName, 'Nguyễn Thị Lan')
  const partners = await app.adapter!.all(
    `SELECT id FROM partner_partner WHERE phone IN ('0912345678', '0912 345 678', '+84912345678')`,
  )
  assert.deepEqual(
    partners.map((row) => row.id),
    ['lan'],
  )
  // The completion token works once.
  const twice = await call('auth/session/otp/complete', {
    verificationToken,
    displayName: 'Lan',
    password: 'lan-123456',
  })
  assert.equal(twice.status, 422)
  assert.equal(twice.body.error?.messageKey, 'website.customer.error.verificationExpired')

  // The new account: profile, password change, sign out, password sign-in by phone.
  const me = await visitor.request(`${API}/me`)
  assert.equal(((await me.json()) as { data: { customer: Row } }).data.customer.displayName, 'Nguyễn Thị Lan')
  const renamed = await visitor.request(`${API}/me/profile`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', 'x-csrf-token': csrf },
    body: JSON.stringify({ displayName: 'Lan Nguyễn' }),
  })
  assert.equal(renamed.status, 200)
  const changed = await call(
    'auth/password',
    { currentPassword: 'lan-123456', newPassword: 'lan-654321' },
    {
      'x-csrf-token': csrf,
    },
  )
  assert.equal(changed.status, 200)
  const signOut = await call('auth/logout', {}, { 'x-csrf-token': String(changed.body.data?.csrfToken) })
  assert.equal(signOut.status, 200)
  assert.equal(
    (await call('auth/session/login', { phone: '0912345678', password: 'lan-123456' })).status,
    401,
  )
  const back = await call('auth/session/login', { phone: '+84 912 345 678', password: 'lan-654321' })
  assert.equal(back.status, 200)
  assert.equal((back.body.data?.customer as Row | undefined)?.displayName, 'Lan Nguyễn')
  assert.equal((await call('auth/phone/check', { phone: '0912345678' })).body.data?.nextStep, 'password')

  // A known number may sign in by code too; a token client then refreshes and signs out.
  const loginAsk = await call('auth/otp/request', { phone: '0708580468' })
  assert.equal(loginAsk.status, 202)
  assert.equal(outbox.at(-1)?.purpose, 'login')
  const tokens = await call('auth/token/otp/verify', { phone: '0708580468', code: lastCode() })
  assert.equal(tokens.status, 200)
  assert.equal((tokens.body.data?.customer as Row | undefined)?.displayName, 'Chị Cúc')
  const refreshToken = String(tokens.body.data?.refreshToken)
  const refreshed = await call('auth/token/refresh', { refreshToken }, { 'idempotency-key': 'otp-refresh-1' })
  assert.equal(refreshed.status, 200)
  const bearer = String(refreshed.body.data?.accessToken)
  assert.notEqual(bearer, String(tokens.body.data?.accessToken))
  const out = await visitor.request(`${API}/auth/logout`, {
    method: 'POST',
    headers: { authorization: `Bearer ${bearer}` },
  })
  assert.equal(out.status, 200)

  // A code lapses.
  await call('auth/otp/request', { phone: '0987654321' })
  const stale = lastCode()
  await app.adapter!.run(
    `UPDATE website_customer_otp_challenge SET "expiresAt" = ? WHERE "phoneNormalized" = ?`,
    [new Date(Date.now() - 1000).toISOString(), '+84987654321'],
  )
  const lapsed = await call('auth/session/otp/verify', { phone: '0987654321', code: stale })
  assert.equal(lapsed.status, 401)
  assert.equal(lapsed.body.error?.messageKey, 'website.customer.error.otpExpired')

  // Five wrong answers spend a code, even for the right one after them.
  await call('auth/otp/request', { phone: '0987654321' })
  const guarded = lastCode()
  const miss = guarded === '000000' ? '111111' : '000000'
  for (let attempt = 1; attempt <= 4; attempt += 1)
    assert.equal((await call('auth/session/otp/verify', { phone: '0987654321', code: miss })).status, 401)
  const fifth = await call('auth/session/otp/verify', { phone: '0987654321', code: miss })
  assert.equal(fifth.status, 429)
  assert.equal(fifth.body.error?.messageKey, 'website.customer.error.otpAttempts')
  const late = await call('auth/session/otp/verify', { phone: '0987654321', code: guarded })
  assert.equal(late.status, 429)
  // A newer code spends the older one.
  await call('auth/otp/request', { phone: '0987654321' })
  const older = lastCode()
  await call('auth/otp/request', { phone: '0987654321' })
  if (older !== lastCode())
    assert.equal((await call('auth/session/otp/verify', { phone: '0987654321', code: older })).status, 401)

  // Five codes an hour per number: this one has had four, so one more goes and the next does not.
  assert.equal((await call('auth/otp/request', { phone: '0987654321' })).status, 202)
  const capped = await call('auth/otp/request', { phone: '0987654321' })
  assert.equal(capped.status, 429)
  assert.equal(capped.body.error?.messageKey, 'website.customer.error.rateLimit')

  // A channel that cannot deliver is said so, and nothing is claimed sent.
  refuse = true
  assert.equal((await call('auth/otp/request', { phone: '0355555555' })).status, 503)
  refuse = false

  // Twenty asks an hour per sender, across numbers. Nine reached the meter so far — the capped
  // one and the undelivered one count too — so eleven more fit and the twelfth does not.
  const before = outbox.length
  let limited = 0
  for (let n = 0; n < 12; n += 1) {
    const status = (await call('auth/otp/request', { phone: `03${String(10_000_000 + n).padStart(8, '0')}` }))
      .status
    if (status === 429) limited += 1
  }
  assert.equal(outbox.length - before, 11, 'eleven more asks fit in the sender window')
  assert.equal(limited, 1)

  // No code was ever in an answer or on the console.
  const codes = outbox.map((row) => String(row.code))
  for (const code of codes) {
    for (const text of answers) assert.ok(!text.includes(code), 'a code reached an answer')
    for (const line of printed) assert.ok(!line.includes(code), 'a code reached the console')
  }
  const stored = await app.adapter!.all('SELECT * FROM website_customer_otp_challenge')
  for (const row of stored)
    for (const code of codes)
      assert.ok(!Object.values(row).some((value) => String(value) === code), 'a code was stored')
})

/**
 * A channel that is down costs the number nothing: its hourly codes are not used up and the code it
 * already holds keeps working. The sender's asks still count, so a script gains nothing by it.
 */
test('Customer code the channel could not deliver', async (t) => {
  const { app } = await bootOtpSite()
  t.after(() => app.close())
  t.after(() => {
    refuse = false
    unreachable = false
  })
  const visitor = app.client.anonymous()
  const call = async (phone: string) => {
    const response = await visitor.request(`${API}/auth/otp/request`, json({ phone }))
    await response.text()
    return response.status
  }
  const verify = async (phone: string, code: string) => {
    const response = await visitor.request(`${API}/auth/session/otp/verify`, json({ phone, code }))
    return { status: response.status, body: (await response.json()) as { data?: Row; error?: Row } }
  }

  assert.equal(await call('0912000111'), 202)
  const held = String(outbox.at(-1)?.code)
  refuse = true
  for (let n = 0; n < 5; n += 1) assert.equal(await call('0912000111'), 503)
  refuse = false
  const rows = await app.adapter!.all(
    `SELECT "pendingSend" FROM website_customer_otp_challenge WHERE "phoneNormalized" = ?`,
    ['+84912000111'],
  )
  assert.equal(rows.length, 1, 'an undelivered code was left behind')
  assert.ok(!rows[0]!.pendingSend)
  // The code sent before the failures still answers.
  const answered = await verify('0912000111', held)
  assert.equal(answered.status, 200)
  assert.equal(answered.body.data?.nextStep, 'complete')
  // A number the channel reaches nobody at is told so, not to wait and retry; it costs no slot either.
  unreachable = true
  const nobody = await visitor.request(`${API}/auth/otp/request`, json({ phone: '0912000111' }))
  unreachable = false
  assert.equal(nobody.status, 422)
  assert.equal(
    ((await nobody.json()) as { error?: Row }).error?.messageKey,
    'website.customer.error.otpRecipientUnreachable',
  )
  // Only the one delivered code took a slot: four more go, and the fifth after them does not.
  for (let n = 0; n < 4; n += 1) assert.equal(await call('0912000111'), 202)
  assert.equal(await call('0912000111'), 429)

  // Every ask reached the sender's meter, the undelivered and the capped ones too: twelve so far,
  // so eight more fit in the hour and the ninth does not.
  const statuses: number[] = []
  for (let n = 0; n < 9; n += 1) statuses.push(await call(`03${String(20_000_000 + n).padStart(8, '0')}`))
  assert.deepEqual(statuses, [...Array(8).fill(202), 429])
})

/** Codes and completion tokens a day past use are swept, a bounded batch at a time; live ones stay. */
test('Customer codes long lapsed are swept', async (t) => {
  const { app, fixture } = await bootOtpSite()
  t.after(() => app.close())
  const visitor = app.client.anonymous()
  const asked = await visitor.request(`${API}/auth/otp/request`, json({ phone: '0912000222' }))
  assert.equal(asked.status, 202)
  const [live] = await app.adapter!.all('SELECT * FROM website_customer_otp_challenge')
  assert.ok(live)
  const hour = 60 * 60 * 1000
  const at = (offset: number) => new Date(Date.now() + offset).toISOString()
  const plant = (id: string, expiresAt: string, completionExpiresAt: string | null) =>
    app.adapter!.run(
      `INSERT INTO website_customer_otp_challenge
        (id, "realmId", "phoneNormalized", purpose, "codeSalt", "codeDigest", "failedAttempts",
         "createdAt", "expiresAt", "completionExpiresAt")
       VALUES (?, ?, ?, 'signup', 's', 'd', 0, ?, ?, ?)`,
      [id, live!.realmId, '+84912000333', at(-72 * hour), expiresAt, completionExpiresAt],
    )
  await plant('old-1', at(-48 * hour), null)
  await plant('old-2', at(-47 * hour), null)
  await plant('old-3', at(-30 * hour), at(-29 * hour))
  // Its code lapsed long ago, but its completion token only lately: kept to say it lapsed.
  await plant('recent-token', at(-30 * hour), at(-hour))
  const ids = async () =>
    (await app.adapter!.all('SELECT id FROM website_customer_otp_challenge ORDER BY id')).map((row) =>
      String(row.id),
    )

  await fixture('website.pruneCustomerOtp', { limit: 2 })
  assert.deepEqual(await ids(), ['old-3', 'recent-token', String(live!.id)].sort())
  await fixture('website.pruneCustomerOtp', {})
  assert.deepEqual(await ids(), ['recent-token', String(live!.id)].sort())
  // The live code still answers.
  const answered = await visitor.request(
    `${API}/auth/session/otp/verify`,
    json({ phone: '0912000222', code: String(outbox.at(-1)?.code) }),
  )
  assert.equal(answered.status, 200)
})

/** Two storefronts of one brand share one customer base: an account opened on one signs in on both. */
test('Customer realm shared between two sites', async (t) => {
  const { app, fixture } = await bootWebsiteStudio(undefined, { deployment: 'commerce' })
  t.after(() => app.close())
  await fixture('partner.savePartner', { id: 'cuc', kind: 'person', name: 'Chị Cúc', phone: '0708580468' })
  await fixture('website.issueCustomerAccess', {
    siteId: 'site-a',
    partnerId: 'cuc',
    phone: '0708580468',
    password: 'cuc-123456',
  })
  const alone = (await fixture('website.customerAccessForSite', {
    siteId: 'site-a2',
    partnerId: 'cuc',
  })) as Row
  assert.equal(alone.account, null)
  const shared = (await fixture('website.shareCustomerRealm', {
    siteId: 'site-a2',
    withSiteId: 'site-a',
  })) as Row
  const first = (await fixture('website.customerAccessForSite', {
    siteId: 'site-a',
    partnerId: 'cuc',
  })) as Row
  assert.equal(shared.realmId, first.realmId)
  const both = (await fixture('website.customerAccessForSite', {
    siteId: 'site-a2',
    partnerId: 'cuc',
  })) as Row
  assert.equal((both.account as Row)?.displayName, 'Chị Cúc')
  // Sharing again changes nothing.
  assert.equal(
    ((await fixture('website.shareCustomerRealm', { siteId: 'site-a2', withSiteId: 'site-a' })) as Row)
      .realmId,
    first.realmId,
  )
})

/**
 * An account brought over from the old storefront keeps its number, name and partner but no
 * password. Its owner is sent to a code, not a password, and the code leads to setting one on that
 * same account: no second account, no other partner.
 */
test('Customer account without a password sets one by code', async (t) => {
  const { app, fixture } = await bootOtpSite()
  t.after(() => app.close())
  await fixture('partner.savePartner', { id: 'mai', kind: 'person', name: 'Chị Mai', phone: '0903 111 222' })
  await fixture('website.issueCustomerAccess', {
    siteId: 'site-a',
    partnerId: 'mai',
    phone: '0903111222',
    password: 'not-carried-over',
  })
  const accountOf = () =>
    app.adapter!.all(
      `SELECT id, "partnerId", "displayName" FROM website_customer_account WHERE "phoneNormalized" = ?`,
      ['+84903111222'],
    )
  const [imported] = await accountOf()
  assert.ok(imported)
  // What an import leaves: the account, and no credential.
  await app.adapter!.run('DELETE FROM website_customer_credential WHERE "accountId" = ?', [imported.id])

  const visitor = app.client.anonymous()
  const call = async (path: string, body: unknown) => {
    const response = await visitor.request(`${API}/${path}`, json(body))
    const text = await response.text()
    return { status: response.status, body: (text ? JSON.parse(text) : {}) as { data?: Row; error?: Row } }
  }

  const checked = await call('auth/phone/check', { phone: '0903111222' })
  assert.deepEqual(checked.body.data, { phone: '+84903111222', nextStep: 'otp' })
  assert.equal(
    (await call('auth/session/login', { phone: '0903111222', password: 'not-carried-over' })).status,
    401,
  )

  const sentBefore = outbox.length
  assert.equal((await call('auth/otp/request', { phone: '0903111222' })).status, 202)
  assert.equal(outbox.length, sentBefore + 1)
  assert.equal(outbox.at(-1)!.purpose, 'claim')
  const verified = await call('auth/session/otp/verify', {
    phone: '0903111222',
    code: String(outbox.at(-1)!.code),
  })
  assert.equal(verified.status, 200)
  assert.equal(verified.body.data?.nextStep, 'complete')
  const verificationToken = String(verified.body.data?.verificationToken)

  // No name needed: the account keeps the one on file.
  const set = await call('auth/session/otp/complete', { verificationToken, password: 'mai-123456' })
  assert.equal(set.status, 201)
  assert.equal((set.body.data?.customer as Row | undefined)?.displayName, 'Chị Mai')
  assert.deepEqual(await accountOf(), [imported])
  const partners = await app.adapter!.all(
    `SELECT id FROM partner_partner WHERE phone IN ('0903111222', '0903 111 222', '+84903111222')`,
  )
  assert.deepEqual(
    partners.map((row) => row.id),
    ['mai'],
  )

  // The token is spent, and the number now signs in with its password.
  const twice = await call('auth/session/otp/complete', { verificationToken, password: 'mai-654321' })
  assert.equal(twice.status, 422)
  assert.equal(twice.body.error?.messageKey, 'website.customer.error.verificationExpired')
  assert.equal((await call('auth/phone/check', { phone: '0903111222' })).body.data?.nextStep, 'password')
  assert.equal(
    (await call('auth/session/login', { phone: '0903111222', password: 'mai-654321' })).status,
    401,
  )
  assert.equal(
    (await call('auth/session/login', { phone: '0903111222', password: 'mai-123456' })).status,
    200,
  )
  // A new number still has to give a name.
  await call('auth/otp/request', { phone: '0904555666' })
  const newcomer = await call('auth/session/otp/verify', {
    phone: '0904555666',
    code: String(outbox.at(-1)!.code),
  })
  const nameless = await call('auth/session/otp/complete', {
    verificationToken: String(newcomer.body.data?.verificationToken),
    password: 'new-123456',
  })
  assert.equal(nameless.status, 422)
  assert.equal(nameless.body.error?.messageKey, 'website.customer.error.invalidName')
})
