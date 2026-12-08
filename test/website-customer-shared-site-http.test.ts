import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { Row, Scope } from '@ketvietlab/ketjs'
import { createTestDeployment, type TestDeployment } from '@ketvietlab/ketjs/testing'
import { clientAddressOf } from '../packages/ketsuite/src/modules/channel_api/core.ts'
import { ketsuite } from '../apps/ketsuite/deployment.ts'

const scope: Scope = { company: 'default', companies: ['default'], branches: null }
const ALPHA = 'alpha.example.test'
const BETA = 'beta.example.test'
const GAMMA = 'gamma.example.test'

type Envelope = { data: Row & Row[]; error: { code: string; messageKey?: string } | null }
type Answer = { status: number; body: Envelope; headers: Headers }

/**
 * Three storefronts of one company: alpha and beta share one customer realm, gamma keeps its own.
 * Each sells something different, so whose catalogue and cart an answer holds says which site
 * served it.
 */
const boot = async (t: TestContext) => {
  const e2e = await createTestDeployment(ketsuite, { worker: false })
  t.after(() => e2e.close())
  const seed = async (name: string, input: Record<string, unknown>) =>
    (await e2e.fixture.call<Row>(name, input, { scope })).value as Row
  await seed('partner.savePartner', { id: 'company-partner', kind: 'company', name: 'Ket Retail' })
  await seed('company.saveCompany', { id: 'default', partnerId: 'company-partner', currency: 'VND' })
  await seed('uom.saveUnit', { id: 'unit', name: 'Cái', relativeFactor: '1', sequence: 10, active: true })
  await seed('stock.saveWarehouse', { id: 'main', name: 'Kho chính', code: 'WH' })
  const products = { alpha: 'bag', beta: 'mug', gamma: 'cap' } as const
  for (const [site, product] of Object.entries(products)) {
    await seed('website.saveSite', {
      id: site,
      name: site,
      title: site,
      defaultLocale: 'vi',
      theme: 'theme_retail',
    })
    await seed('website.saveDomain', {
      id: `${site}-domain`,
      siteId: site,
      host: `${site}.example.test`,
      primary: true,
    })
    await seed('product.saveTemplate', {
      id: `${product}-template`,
      name: product,
      type: 'goods',
      uomId: 'unit',
      listPrice: '100000',
      saleOk: true,
      purchaseOk: true,
    })
    await seed('product.saveVariant', {
      id: product,
      templateId: `${product}-template`,
      defaultCode: product,
    })
    await seed('website_retail.saveCatalogItem', {
      id: `${site}:${product}`,
      siteId: site,
      productId: product,
      active: true,
      position: 10,
    })
    await seed('website_retail.saveStoreSettings', {
      id: `${site}:store`,
      siteId: site,
      warehouseId: 'main',
      defaultUomId: 'unit',
      orderPolicy: 'quotation',
    })
  }
  const shared = await seed('website.shareCustomerRealm', { siteId: 'beta', withSiteId: 'alpha' })
  assert.equal(shared.ok, true)

  const call = async (
    path: string,
    init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
  ): Promise<Answer> => {
    const headers: Record<string, string> = { ...(init.headers ?? {}) }
    if (init.body !== undefined) headers['content-type'] = 'application/json'
    const response = await e2e.client.request(`/api/customer/v1/${path}`, {
      method: init.method ?? 'GET',
      headers,
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    })
    const text = await response.text()
    return {
      status: response.status,
      body: (text ? JSON.parse(text) : {}) as Envelope,
      headers: response.headers,
    }
  }
  return { e2e, seed, call }
}

const site = (host: string, extra: Record<string, string> = {}) => ({ 'x-channel-site': host, ...extra })
const productIds = (answer: Answer) => (answer.body.data as Row[]).map((item) => item.id)

test('Shared customer realm: each request gets the catalogue and cart of the site it names', async (t) => {
  const { call } = await boot(t)

  // A guest: the named site answers, ahead of a realm header and with no fallback.
  assert.deepEqual(productIds(await call('retail/products', { headers: site(ALPHA) })), ['bag'])
  assert.deepEqual(productIds(await call('retail/products', { headers: site(BETA) })), ['mug'])
  const realm = (
    await call('auth/phone/check', { method: 'POST', body: { phone: '0912000111' }, headers: site(ALPHA) })
  ).status
  assert.equal(realm, 200)
  assert.deepEqual(
    productIds(
      await call('retail/products', { headers: site(BETA, { 'x-channel-realm': 'site:default:alpha' }) }),
    ),
    ['mug'],
  )
  for (const unknown of ['nowhere.example.test', 'bad host/x'])
    assert.equal(
      (await call('retail/products', { headers: site(unknown, { 'x-channel-realm': 'site:default:alpha' }) }))
        .status,
      404,
      unknown,
    )
  const guestCart = await call('retail/carts', { method: 'POST', body: {}, headers: site(BETA) })
  assert.equal(guestCart.status, 201)
  assert.equal((guestCart.body.data.cart as Row).siteId, 'beta')

  // A bearer customer who signed up on alpha shops on beta as a beta customer.
  const registered = await call('auth/token/register', {
    method: 'POST',
    body: { displayName: 'Lan', email: 'lan@example.test', password: 'lan-123456' },
    headers: site(ALPHA),
  })
  assert.equal(registered.status, 201)
  const bearer = { authorization: `Bearer ${String(registered.body.data.accessToken)}` }
  for (const [host, product, siteId] of [
    [ALPHA, 'bag', 'alpha'],
    [BETA, 'mug', 'beta'],
  ] as const) {
    assert.deepEqual(productIds(await call('retail/products', { headers: site(host, bearer) })), [product])
    const started = await call('retail/carts', { method: 'POST', body: {}, headers: site(host, bearer) })
    assert.equal(started.status, 201, host)
    const cart = started.body.data.cart as Row
    assert.equal(cart.siteId, siteId)
    assert.equal(cart.claimed, true)
    const filled = await call('retail/cart/lines', {
      method: 'PUT',
      body: { productId: product, quantity: '1' },
      headers: site(host, { ...bearer, 'x-cart-token': String(started.body.data.cartToken) }),
    })
    assert.equal(filled.status, 200, host)
    const read = await call('retail/cart', {
      headers: site(host, { ...bearer, 'x-cart-token': String(started.body.data.cartToken) }),
    })
    assert.deepEqual(
      ((read.body.data.lines as Row[]) ?? []).map((line) => line.productId),
      [product],
    )
  }
  // A product of the other site is not for sale here.
  const beta = await call('retail/carts', { method: 'POST', body: {}, headers: site(BETA, bearer) })
  const foreign = await call('retail/cart/lines', {
    method: 'PUT',
    body: { productId: 'bag', quantity: '1' },
    headers: site(BETA, { ...bearer, 'x-cart-token': String(beta.body.data.cartToken) }),
  })
  assert.notEqual(foreign.status, 200)
  // The token is the realm's: a site with a realm of its own does not know it.
  assert.equal((await call('me', { headers: site(GAMMA, bearer) })).status, 401)
  assert.equal((await call('me', { headers: site(BETA, bearer) })).status, 200)
  // A site that does not resolve is no site, signed in or not: never the realm's primary one.
  for (const nowhere of ['nowhere.example.test', 'bad host/x']) {
    assert.equal((await call('retail/products', { headers: site(nowhere, bearer) })).status, 404, nowhere)
    assert.notEqual((await call('me', { headers: site(nowhere, bearer) })).status, 200, nowhere)
  }

  // A cookie customer who signed in on beta reads alpha's catalogue on alpha, and beta's on beta.
  const opened = await call('auth/session/register', {
    method: 'POST',
    body: { displayName: 'Mai', email: 'mai@example.test', password: 'mai-123456' },
    headers: site(BETA),
  })
  assert.equal(opened.status, 201)
  const cookie = String(opened.headers.get('set-cookie') ?? '').split(';')[0]!
  const csrf = String(opened.body.data.csrfToken)
  const session = { cookie, 'x-csrf-token': csrf }
  for (const [host, product, siteId] of [
    [BETA, 'mug', 'beta'],
    [ALPHA, 'bag', 'alpha'],
  ] as const) {
    assert.equal((await call('me', { headers: site(host, session) })).status, 200, host)
    assert.deepEqual(productIds(await call('retail/products', { headers: site(host, session) })), [product])
    const started = await call('retail/carts', { method: 'POST', body: {}, headers: site(host, session) })
    assert.equal(started.status, 201, host)
    assert.equal((started.body.data.cart as Row).siteId, siteId)
    assert.equal((started.body.data.cart as Row).claimed, true)
  }
  // Gamma keeps its own realm: the session is not one of its customers.
  assert.equal((await call('me', { headers: site(GAMMA, session) })).status, 401)
  for (const nowhere of ['nowhere.example.test', 'bad host/x']) {
    assert.equal((await call('retail/products', { headers: site(nowhere, session) })).status, 404, nowhere)
    assert.notEqual((await call('me', { headers: site(nowhere, session) })).status, 200, nowhere)
  }
})

test('A browser names only its own site, and may call from a site served here', async (t) => {
  const { call } = await boot(t)
  // Same page, other site's name: refused, not answered as either.
  assert.equal(
    (await call('retail/products', { headers: site(ALPHA, { origin: `https://${BETA}` }) })).status,
    404,
  )
  const own = await call('retail/products', { headers: site(BETA, { origin: `https://${BETA}` }) })
  assert.deepEqual(productIds(own), ['mug'])
  assert.equal(own.headers.get('access-control-allow-origin'), `https://${BETA}`)
  const preflight = await call('retail/products', {
    method: 'OPTIONS',
    headers: { origin: `https://${BETA}`, 'access-control-request-headers': 'x-channel-site' },
  })
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('access-control-allow-origin'), `https://${BETA}`)
  assert.match(String(preflight.headers.get('access-control-allow-headers')), /x-channel-site/)
  const stranger = await call('retail/products', {
    method: 'OPTIONS',
    headers: { origin: 'https://elsewhere.example.test' },
  })
  assert.equal(stranger.headers.get('access-control-allow-origin'), null)
  assert.equal(
    (await call('retail/products', { headers: { origin: 'https://elsewhere.example.test', ...site(BETA) } }))
      .status,
    404,
  )
})

test('Sender limits follow the client behind a trusted proxy, and only there', async (t) => {
  const trusted = process.env.KET_CHANNEL_TRUSTED_PROXIES
  t.after(() => {
    if (trusted === undefined) delete process.env.KET_CHANNEL_TRUSTED_PROXIES
    else process.env.KET_CHANNEL_TRUSTED_PROXIES = trusted
  })
  const { call } = await boot(t)
  const check = (forwardedFor: string, phone: string) =>
    call('auth/phone/check', {
      method: 'POST',
      body: { phone },
      headers: site(ALPHA, { 'x-forwarded-for': forwardedFor }),
    })
  const spend = async (forwardedFor: string, phone: string) => {
    let last = 200
    for (let index = 0; index < 30 && last === 200; index++) last = (await check(forwardedFor, phone)).status
    assert.equal(last, 200, 'the allowance ran out early')
    return (await check(forwardedFor, phone)).status
  }

  // Behind the proxy the test connects through, two clients have an allowance each.
  process.env.KET_CHANNEL_TRUSTED_PROXIES = '127.0.0.0/8, ::1'
  assert.equal(await spend('203.0.113.7', '0912000201'), 429)
  assert.equal((await check('203.0.113.8', '0912000201')).status, 200)

  // A connection from anywhere else is its own address, whatever it claims to forward for.
  process.env.KET_CHANNEL_TRUSTED_PROXIES = '10.255.255.1'
  assert.equal(await spend('198.51.100.1', '0912000202'), 429)
  assert.equal((await check('198.51.100.2', '0912000202')).status, 429)
})

test('Sharing a customer realm refuses what it cannot do quietly', async (t) => {
  const { seed, call } = await boot(t)
  const refused = async (input: Record<string, unknown>) => {
    const answer = await seed('website.shareCustomerRealm', input)
    assert.equal(answer.ok, false, JSON.stringify(input))
    return String((answer.errors as Row[])?.[0]?.message)
  }
  assert.equal(await refused({ siteId: 'alpha', withSiteId: 'alpha' }), 'website.customer.error.sameSite')
  assert.equal(
    await refused({ siteId: 'missing', withSiteId: 'alpha' }),
    'website.customer.error.siteNotFound',
  )
  const own = await call('auth/token/register', {
    method: 'POST',
    body: { displayName: 'Cúc', email: 'cuc@example.test', password: 'cuc-123456' },
    headers: site(GAMMA),
  })
  assert.equal(own.status, 201)
  assert.equal(
    await refused({ siteId: 'gamma', withSiteId: 'alpha' }),
    'website.customer.error.realmHasAccounts',
  )
  // Still its own realm: its customer still signs in there.
  const bearer = { authorization: `Bearer ${String(own.body.data.accessToken)}` }
  assert.equal((await call('me', { headers: site(GAMMA, bearer) })).status, 200)
  const moved = await seed('website.shareCustomerRealm', {
    siteId: 'gamma',
    withSiteId: 'alpha',
    leaveAccounts: true,
  })
  assert.equal(moved.ok, true)
  assert.equal((await call('me', { headers: site(GAMMA, bearer) })).status, 401)
})

test('The trusted proxy list ignores entries it cannot read, and forwarded ports', (t) => {
  const trusted = process.env.KET_CHANNEL_TRUSTED_PROXIES
  t.after(() => {
    if (trusted === undefined) delete process.env.KET_CHANNEL_TRUSTED_PROXIES
    else process.env.KET_CHANNEL_TRUSTED_PROXIES = trusted
  })
  const from = (peer: string, forwardedFor?: string) =>
    clientAddressOf({
      socket: { remoteAddress: peer },
      headers: forwardedFor === undefined ? {} : { 'x-forwarded-for': forwardedFor },
    } as unknown as Parameters<typeof clientAddressOf>[0])

  // A prefix that is missing or not a number trusts nothing, rather than every peer as a /0.
  for (const malformed of ['10.0.0.0/', '10.0.0.0/abc', '10.0.0.0/99', '10.0.0.0/8/8', '0.0.0.0/-0']) {
    process.env.KET_CHANNEL_TRUSTED_PROXIES = malformed
    assert.equal(from('203.0.113.9', '1.1.1.1'), '203.0.113.9', malformed)
  }
  process.env.KET_CHANNEL_TRUSTED_PROXIES = '10.0.0.0/8'
  assert.equal(from('10.1.2.3', '198.51.100.7'), '198.51.100.7')
  assert.equal(from('203.0.113.9', '198.51.100.7'), '203.0.113.9')
  // A proxy that writes the client's port still names the client.
  assert.equal(from('10.1.2.3', '198.51.100.7:4711'), '198.51.100.7')
  assert.equal(from('10.1.2.3', '[2001:db8::7]:4711'), '2001:db8::7')
  assert.equal(from('10.1.2.3', 'not-an-address'), '10.1.2.3')
})
