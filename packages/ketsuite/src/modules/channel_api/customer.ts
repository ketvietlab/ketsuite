import { randomBytes, randomInt, randomUUID } from 'node:crypto'
import type { Route, ServeContext } from '@ketvietlab/ketjs'
import {
  CHANNEL_API_VERSION,
  bearerOf,
  channelError,
  clientAddressOf,
  csrfTokenFor,
  defineChannelRoute,
  hostOf,
  registerChannelIdentity,
  registerChannelOrigin,
  registerChannelRealm,
  routesOf,
  sameOrigin,
  sha256,
  stableHash,
} from './core.ts'
import type { ChannelAccount, ChannelIdentity } from './core.ts'

type Req = Parameters<Route>[1]
type Account = ChannelAccount
type Identity = ChannelIdentity

const COOKIE = 'ket_customer_session'
const schema = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'object',
  additionalProperties: false,
  properties,
  ...(required.length ? { required } : {}),
})
const string = { type: 'string' }
/** Sign in with an email or, where staff issued the account, a phone number. */
const authBody = schema(
  { email: { type: 'string', format: 'email' }, phone: { type: 'string', maxLength: 32 }, password: string },
  ['password'],
)
const registerBody = schema(
  { displayName: string, email: { type: 'string', format: 'email' }, password: string },
  ['displayName', 'email', 'password'],
)
const envelope = schema({ data: {}, error: {}, meta: { type: 'object' } })
const forgotBody = schema({
  email: { type: 'string', format: 'email' },
  phone: { type: 'string', maxLength: 32 },
})
const resetBody = schema({ token: { type: 'string', maxLength: 128 }, password: string }, [
  'token',
  'password',
])
/** Where a mailed link lands: the reset page of the site the visitor asked from. */
const RESET_WINDOW_MS = 60 * 60_000

const hostnameOf = (req: Req): string => {
  try {
    return new URL(`http://${hostOf(req)}`).hostname.toLowerCase()
  } catch {
    return ''
  }
}
const cookieOf = (req: Req): string | null => {
  for (const part of String(req.headers.cookie ?? '').split(';')) {
    const [name, ...value] = part.trim().split('=')
    if (name === COOKIE) return decodeURIComponent(value.join('='))
  }
  return null
}
const cookieHeader = (req: Req, token: string, maxAge: number): string => {
  const forwarded = String(req.headers['x-forwarded-proto'] ?? '').toLowerCase()
  const secure = forwarded === 'https' || (req.socket as { encrypted?: boolean }).encrypted === true
  return [
    `${COOKIE}=${encodeURIComponent(token)}`,
    'Path=/api/customer/v1',
    'HttpOnly',
    'SameSite=Lax',
    ...(secure ? ['Secure'] : []),
    `Max-Age=${Math.max(0, Math.floor(maxAge))}`,
  ].join('; ')
}
const rateKeyOf = (req: Req): string =>
  sha256(`${clientAddressOf(req)}\n${String(req.headers['user-agent'] ?? '')}`)
const publicAccount = (account: Account) => ({
  id: account.id,
  displayName: account.displayName,
  email: account.email,
  phone: account.phone ?? null,
})

/** The site a hostname serves here, with the realm that signs its customers in. */
const siteContextFor = async (ctx: ServeContext, url: URL, req: Req, host: string) => {
  const site = (await ctx.callUnchecked('website.resolveSite', { host }, url, req)) as {
    id?: string
  } | null
  if (!site?.id) return null
  const realm = (await ctx.callUnchecked('website.customerRealmForSite', { siteId: site.id }, url, req)) as {
    id?: string
    key?: string
  } | null
  return realm?.id
    ? { siteId: String(site.id), realmId: String(realm.id), realmKey: String(realm.key ?? realm.id) }
    : null
}

const hostnameIn = (value: string): string => {
  try {
    return new URL(`http://${value.trim()}`).hostname.toLowerCase()
  } catch {
    return ''
  }
}

/** The hostname a caller named in `x-channel-site`, `''` when it named none, `null` when it is not a hostname. */
const namedSiteOf = (req: Req): string | null => {
  const raw = req.headers['x-channel-site']
  if (raw === undefined) return ''
  const value = String(raw).trim()
  if (!value || value.length > 253 || /[\s/@?#]/.test(value)) return null
  return hostnameIn(value) || null
}

/**
 * Which realm — and so which site — this request belongs to.
 *
 * In order: the site a caller names in `x-channel-site` (its hostname, looked up exactly as a
 * Host would be), then the Host itself, then a realm named in `x-channel-realm`, which answers
 * with the realm's primary site. The header is for a caller that cannot set Host — a storefront
 * rendering on a server, calling the API on an internal address — and it only chooses among the
 * sites this deployment serves; it grants nothing a Host could not. A named site that does not
 * resolve is no site, never another one. A browser may name only the site it is on.
 *
 * Every profile route that reads site-scoped data needs this, which is why it is exported rather
 * than kept for authentication.
 */
export const channelRealmContext = async (ctx: ServeContext, url: URL, req: Req) => {
  const named = namedSiteOf(req)
  if (named === null) return null
  if (named) {
    const origin = String(req.headers.origin ?? '')
    if (origin) {
      let originHost = ''
      try {
        originHost = new URL(origin).hostname.toLowerCase()
      } catch {}
      if (originHost !== named) return null
    }
    return siteContextFor(ctx, url, req, named)
  }
  const host = hostnameOf(req)
  if (host) {
    const context = await siteContextFor(ctx, url, req, host)
    if (context) return context
  }
  const key = String(req.headers['x-channel-realm'] ?? '').trim()
  if (!key) return null
  const realm = (await ctx.callUnchecked('website.customerRealmByKey', { key }, url, req)) as {
    id?: string
    key?: string
  } | null
  if (!realm?.id) return null
  const link = (await ctx.callUnchecked(
    'website.primaryCustomerSiteForRealm',
    { realmId: realm.id },
    url,
    req,
  )) as {
    siteId?: string
  } | null
  return {
    siteId: link?.siteId ? String(link.siteId) : null,
    realmId: String(realm.id),
    realmKey: String(realm.key ?? key),
  }
}

const startCookieSession = async (ctx: ServeContext, url: URL, req: Req, account: Account) => {
  const token = randomBytes(32).toString('base64url')
  const session = (await ctx.callUnchecked(
    'website.startCustomerSession',
    { id: randomUUID(), accountId: account.id, tokenDigest: sha256(token), networkFingerprint: null },
    url,
    req,
  )) as { absoluteExpiresAt?: string } | null
  if (!session?.absoluteExpiresAt) return null
  const maxAge = (new Date(session.absoluteExpiresAt).getTime() - Date.now()) / 1000
  return { token, cookie: cookieHeader(req, token, maxAge), csrfToken: csrfTokenFor(token) }
}

const issueTokens = async (ctx: ServeContext, url: URL, req: Req, account: Account) => {
  const accessToken = randomBytes(32).toString('base64url')
  const refreshToken = randomBytes(48).toString('base64url')
  const grant = (await ctx.callUnchecked(
    'website.issueCustomerTokenGrant',
    {
      id: randomUUID(),
      accountId: account.id,
      accessDigest: sha256(accessToken),
      refreshDigest: sha256(refreshToken),
    },
    url,
    req,
  )) as { accessExpiresAt?: string; refreshExpiresAt?: string } | null
  return grant?.accessExpiresAt
    ? {
        tokenType: 'Bearer',
        accessToken,
        refreshToken,
        accessExpiresAt: grant.accessExpiresAt,
        refreshExpiresAt: grant.refreshExpiresAt,
      }
    : null
}

export const customerIdentity = async (ctx: ServeContext, url: URL, req: Req): Promise<Identity | null> => {
  const bearer = bearerOf(req)
  if (bearer) {
    const grant = (await ctx.callUnchecked(
      'website.resolveCustomerAccessToken',
      { accessDigest: sha256(bearer) },
      url,
      req,
    )) as { realmId?: string; account?: Account } | null
    if (!grant?.account || !grant.realmId) return null
    // The site the request is for, when it names one; a token only works on the sites of its realm.
    const context = await channelRealmContext(ctx, url, req)
    if (context && context.realmId !== String(grant.realmId)) return null
    // A request that names a site which does not resolve is for no site, never the realm's primary one.
    if (!context && namedSiteOf(req) !== '') return null
    const link = context?.siteId
      ? { siteId: context.siteId }
      : ((await ctx.callUnchecked(
          'website.primaryCustomerSiteForRealm',
          { realmId: grant.realmId },
          url,
          req,
        )) as {
          siteId?: string
        } | null)
    return {
      account: grant.account,
      accountId: grant.account.id,
      realmId: String(grant.realmId),
      siteId: link?.siteId ? String(link.siteId) : null,
      token: bearer,
      presentation: 'bearer',
    }
  }
  const token = cookieOf(req)
  const context = await channelRealmContext(ctx, url, req)
  if (!token || !context?.siteId) return null
  const session = (await ctx.callUnchecked(
    'website.resolveCustomerSession',
    { siteId: context.siteId, tokenDigest: sha256(token) },
    url,
    req,
  )) as (Account & { accountId: string }) | null
  if (!session) return null
  return {
    account: { ...session, id: session.accountId },
    accountId: session.accountId,
    realmId: session.realmId,
    siteId: context.siteId,
    token,
    presentation: 'cookie',
  }
}

registerChannelIdentity('customer', customerIdentity)
registerChannelRealm(
  'customer',
  async (ctx, url, req) => (await channelRealmContext(ctx, url, req))?.realmId ?? null,
)
// A storefront on its own domain may call the API on the tenant's address: any site served here.
registerChannelOrigin('customer', async (ctx, url, req, origin) =>
  Boolean(await siteContextFor(ctx, url, req, origin.hostname.toLowerCase())),
)

const authFailure = (ctx: ServeContext, url: URL, req: Req, result: unknown, status = 422) => {
  const errors = Array.isArray((result as { errors?: unknown })?.errors)
    ? ((result as { errors: Array<{ field?: string; message?: string; params?: Record<string, unknown> }> })
        .errors ?? [])
    : []
  const first = errors[0]
  const messageKey = first?.message ?? 'website.customer.error.invalidRequest'
  return {
    status: messageKey === 'website.customer.error.rateLimit' ? 429 : status,
    error: channelError(ctx, url, req, messageKey, {
      messageKey,
      params: first?.params ?? {},
      retryable: messageKey === 'website.customer.error.rateLimit',
      fieldErrors: Object.fromEntries(
        errors
          .filter((error) => error.field)
          .map((error) => [
            String(error.field),
            {
              code: error.message ?? messageKey,
              messageKey: error.message ?? messageKey,
              params: error.params ?? {},
            },
          ]),
      ),
    }),
  }
}

/**
 * Registration and sign-in mint the cookie, so there is no session for the facade
 * to key a CSRF check on yet. The origin check is the one that applies here: it
 * stops a third-party page from silently logging a visitor into an account it
 * controls.
 */
const authenticate = async (
  ctx: ServeContext,
  url: URL,
  req: Req,
  body: Record<string, unknown>,
  register: boolean,
  presentation: 'cookie' | 'bearer',
) => {
  if (presentation === 'cookie' && !sameOrigin(req))
    return {
      status: 403,
      error: channelError(ctx, url, req, 'website.customer.error.originMismatch'),
    }
  const context = await channelRealmContext(ctx, url, req)
  if (!context)
    return { status: 404, error: channelError(ctx, url, req, 'website.customer.error.realmUnavailable') }
  const rateKey = rateKeyOf(req)
  const result = (await ctx.callUnchecked(
    register ? 'website.registerCustomer' : 'website.authenticateCustomer',
    register
      ? {
          realmId: context.realmId,
          displayName: body.displayName,
          email: body.email,
          password: body.password,
          rateKey,
        }
      : { realmId: context.realmId, email: body.email, phone: body.phone, password: body.password, rateKey },
    url,
    req,
  )) as { ok?: boolean; account?: Account; errors?: unknown }
  if (!result.ok || !result.account) return authFailure(ctx, url, req, result, register ? 422 : 401)
  return signedIn(ctx, url, req, result.account, presentation, register ? 201 : 200)
}

/** Hand a customer who just proved who they are the session or the tokens their client keeps. */
const signedIn = async (
  ctx: ServeContext,
  url: URL,
  req: Req,
  account: Account,
  presentation: 'cookie' | 'bearer',
  status: number,
) => {
  if (presentation === 'cookie') {
    const session = await startCookieSession(ctx, url, req, account)
    if (!session) return authFailure(ctx, url, req, {}, 401)
    return {
      status,
      data: { customer: publicAccount(account), csrfToken: session.csrfToken },
      headers: { 'set-cookie': session.cookie },
    }
  }
  const tokens = await issueTokens(ctx, url, req, account)
  if (!tokens) return authFailure(ctx, url, req, {}, 401)
  return { status, data: { customer: publicAccount(account), ...tokens } }
}

/**
 * Where a sign-in code goes out: the one live function named `<module>.sendCustomerOtp`.
 *
 * The platform draws the code, keeps its digest and decides who may ask; a deployment's own
 * module carries it to the phone, over whatever channel that company already uses. It is called
 * with `{ realmId, siteId, phone, code, purpose, expiresAt }` (`phone` in E.164, `purpose` one of
 * `login`, `signup` or `claim` — an account with no password yet) and answers `{ sent: true }`. It must not log or store the code. None, or
 * more than one to choose between, and there is no sign-in by code.
 */
export const CUSTOMER_OTP_SENDER_SUFFIX = '.sendCustomerOtp'
const otpSenderOf = async (ctx: ServeContext, req: Req): Promise<string | null> => {
  const senders = Object.keys((await ctx.live(req)).functions).filter((key) =>
    key.endsWith(CUSTOMER_OTP_SENDER_SUFFIX),
  )
  return senders.length === 1 ? senders[0]! : null
}
/** Per network address alone: a client changing its user agent is still one sender of codes. */
const networkKeyOf = (req: Req): string => sha256(`otp\n${clientAddressOf(req)}`)
const otpCode = (): string => String(randomInt(0, 1_000_000)).padStart(6, '0')

/** A refused code reads as a failed sign-in; too many tries, as a limit to wait out. */
const otpFailure = (ctx: ServeContext, url: URL, req: Req, result: unknown) => {
  const failure = authFailure(ctx, url, req, result, 422)
  const key = (result as { errors?: Array<{ message?: string }> })?.errors?.[0]?.message
  if (key === 'website.customer.error.otpAttempts') return { ...failure, status: 429 }
  if (key === 'website.customer.error.otpInvalid' || key === 'website.customer.error.otpExpired')
    return { ...failure, status: 401 }
  return failure
}

const otpUnavailable = (ctx: ServeContext, url: URL, req: Req) => ({
  status: 503,
  error: channelError(ctx, url, req, 'website.customer.error.otpUnavailable', {
    messageKey: 'website.customer.error.otpUnavailable',
    retryable: true,
  }),
})

/** The channel reached nobody at this number: asking again will not help, another way might. */
const otpRecipientUnreachable = (ctx: ServeContext, url: URL, req: Req) => ({
  status: 422,
  error: channelError(ctx, url, req, 'website.customer.error.otpRecipientUnreachable', {
    messageKey: 'website.customer.error.otpRecipientUnreachable',
    retryable: false,
  }),
})

const originRefused = (ctx: ServeContext, url: URL, req: Req) => ({
  status: 403,
  error: channelError(ctx, url, req, 'website.customer.error.originMismatch'),
})
const realmMissing = (ctx: ServeContext, url: URL, req: Req) => ({
  status: 404,
  error: channelError(ctx, url, req, 'website.customer.error.realmUnavailable'),
})

/**
 * Answer a code: an account signs in; a new number, or an account with no password yet, gets the
 * token that opens the account or sets its password.
 */
const verifyOtp = async (
  ctx: ServeContext,
  url: URL,
  req: Req,
  body: Record<string, unknown>,
  presentation: 'cookie' | 'bearer',
) => {
  if (!sameOrigin(req)) return originRefused(ctx, url, req)
  const context = await channelRealmContext(ctx, url, req)
  if (!context) return realmMissing(ctx, url, req)
  const verificationToken = randomBytes(32).toString('base64url')
  const result = (await ctx.callUnchecked(
    'website.verifyCustomerOtp',
    {
      realmId: context.realmId,
      phone: body.phone,
      code: body.code,
      completionDigest: sha256(verificationToken),
      rateKey: networkKeyOf(req),
    },
    url,
    req,
  )) as { ok?: boolean; purpose?: string; account?: Account; completionExpiresAt?: string }
  if (!result?.ok) return otpFailure(ctx, url, req, result)
  if (result.purpose === 'login' && result.account)
    return signedIn(ctx, url, req, result.account, presentation, 200)
  return {
    status: 200,
    data: {
      nextStep: 'complete',
      verificationToken,
      verificationExpiresAt: result.completionExpiresAt ?? null,
    },
  }
}

/** Open the account a verified number asked for, or set its first password, and sign it in. */
const completeOtpSignup = async (
  ctx: ServeContext,
  url: URL,
  req: Req,
  body: Record<string, unknown>,
  presentation: 'cookie' | 'bearer',
) => {
  if (!sameOrigin(req)) return originRefused(ctx, url, req)
  const context = await channelRealmContext(ctx, url, req)
  if (!context) return realmMissing(ctx, url, req)
  const result = (await ctx.callUnchecked(
    'website.completeCustomerOtpSignup',
    {
      realmId: context.realmId,
      completionDigest: sha256(String(body.verificationToken ?? '')),
      displayName: body.displayName,
      password: body.password,
    },
    url,
    req,
  )) as { ok?: boolean; account?: Account }
  if (!result?.ok || !result.account) return authFailure(ctx, url, req, result, 422)
  return signedIn(ctx, url, req, result.account, presentation, 201)
}

const phoneBody = schema({ phone: { type: 'string', maxLength: 32 } }, ['phone'])
const otpVerifyBody = schema(
  { phone: { type: 'string', maxLength: 32 }, code: { type: 'string', maxLength: 16 } },
  ['phone', 'code'],
)
const otpCompleteBody = schema(
  // The name is needed to open an account; setting the first password keeps the one on file.
  { verificationToken: { type: 'string', maxLength: 128 }, displayName: string, password: string },
  ['verificationToken', 'password'],
)

export const customerRoutes = routesOf(
  defineChannelRoute({
    profile: 'customer',
    method: 'GET',
    path: 'bootstrap',
    operationId: 'customer.bootstrap',
    summary: 'Resolve the customer channel context and live capabilities.',
    auth: 'optional-customer',
    responses: { '200': envelope },
    handler: async (ctx, url, req, _params, request) => {
      const context = await channelRealmContext(ctx, url, req)
      const identity = request.identity
      /**
       * What this tenant serves, not what the deployment ships.
       *
       * Enumerating the whole manifest and marking the rest blocked told a
       * shopper which other verticals exist on the box — capability keys for
       * apps their tenant never installed. A shopper cannot install one, so the
       * answer was of no use to them and of some use to everyone else.
       */
      const live = await ctx.live(req)
      const grouped = new Map<string, Set<string>>()
      for (const entry of Object.values(live.routes)) {
        const contract = entry.contract
        if (contract?.profile !== 'customer' || !contract.capability) continue
        const actions = grouped.get(contract.capability.key) ?? new Set<string>()
        actions.add(contract.capability.action)
        grouped.set(contract.capability.key, actions)
      }
      const capabilities = [...grouped.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, actions]) => ({ key, mode: 'enabled', actions: [...actions].sort() }))
      return {
        data: {
          contractVersion: CHANNEL_API_VERSION,
          clientPolicy: null,
          tenant: {
            realmId: context?.realmId ?? identity?.realmId ?? null,
            siteId: context?.siteId ?? identity?.siteId ?? null,
          },
          customer: identity ? publicAccount(identity.account) : null,
          /**
           * A page that reloads has lost the token sign-in handed it, and without one it cannot sign
           * out. Reading it back takes a same-origin script: nothing here allows another origin to.
           */
          csrfToken: identity?.presentation === 'cookie' ? csrfTokenFor(identity.token) : null,
          capabilities,
          capabilityRevision: stableHash(capabilities),
        },
      }
    },
  }),
  defineChannelRoute({
    profile: 'customer',
    method: 'POST',
    path: 'auth/session/register',
    operationId: 'customer.auth.session.register',
    request: { body: registerBody },
    responses: { '201': envelope },
    handler: (ctx, url, req, _params, request) => authenticate(ctx, url, req, request.body, true, 'cookie'),
  }),
  defineChannelRoute({
    profile: 'customer',
    method: 'POST',
    path: 'auth/session/login',
    operationId: 'customer.auth.session.login',
    request: { body: authBody },
    responses: { '200': envelope },
    handler: (ctx, url, req, _params, request) => authenticate(ctx, url, req, request.body, false, 'cookie'),
  }),
  defineChannelRoute({
    profile: 'customer',
    method: 'POST',
    path: 'auth/token/register',
    operationId: 'customer.auth.token.register',
    request: { body: registerBody },
    responses: { '201': envelope },
    handler: (ctx, url, req, _params, request) => authenticate(ctx, url, req, request.body, true, 'bearer'),
  }),
  defineChannelRoute({
    profile: 'customer',
    method: 'POST',
    path: 'auth/token',
    operationId: 'customer.auth.token.issue',
    request: { body: authBody },
    responses: { '200': envelope },
    handler: (ctx, url, req, _params, request) => authenticate(ctx, url, req, request.body, false, 'bearer'),
  }),
  defineChannelRoute({
    profile: 'customer',
    method: 'POST',
    path: 'auth/phone/check',
    operationId: 'customer.auth.phone.check',
    summary: 'Say what a phone number signs in with: its password, or a code that opens an account.',
    request: { body: phoneBody },
    responses: { '200': envelope },
    handler: async (ctx, url, req, _params, request) => {
      if (!sameOrigin(req)) return originRefused(ctx, url, req)
      const context = await channelRealmContext(ctx, url, req)
      if (!context) return realmMissing(ctx, url, req)
      const result = (await ctx.callUnchecked(
        'website.checkCustomerPhone',
        { realmId: context.realmId, phone: request.body.phone, rateKey: networkKeyOf(req) },
        url,
        req,
      )) as { ok?: boolean; phone?: string; nextStep?: string }
      if (!result?.ok) return authFailure(ctx, url, req, result, 422)
      return { data: { phone: result.phone, nextStep: result.nextStep } }
    },
  }),
  defineChannelRoute({
    profile: 'customer',
    method: 'POST',
    path: 'auth/otp/request',
    operationId: 'customer.auth.otp.request',
    summary: 'Send a one-time code to a phone number, to sign in or to open an account.',
    request: { body: phoneBody },
    responses: { '202': envelope },
    /**
     * The code goes to the sender and nowhere else: not into the answer, not into a log. A number
     * whose account is closed hears the same answer and is sent nothing.
     */
    handler: async (ctx, url, req, _params, request) => {
      if (!sameOrigin(req)) return originRefused(ctx, url, req)
      const context = await channelRealmContext(ctx, url, req)
      if (!context) return realmMissing(ctx, url, req)
      const sender = await otpSenderOf(ctx, req)
      if (!sender) return otpUnavailable(ctx, url, req)
      const code = otpCode()
      const challenge = (await ctx.callUnchecked(
        'website.requestCustomerOtp',
        {
          id: randomUUID(),
          realmId: context.realmId,
          phone: request.body.phone,
          code,
          rateKey: networkKeyOf(req),
        },
        url,
        req,
      )) as { ok?: boolean; challengeId?: string; phone?: string; purpose?: string; expiresAt?: string }
      if (!challenge?.ok) return authFailure(ctx, url, req, challenge, 422)
      if (challenge.challengeId) {
        let sent = false
        let reason: unknown = null
        try {
          const delivery = (await ctx.callUnchecked(
            sender,
            {
              realmId: context.realmId,
              siteId: context.siteId,
              phone: challenge.phone,
              code,
              purpose: challenge.purpose,
              expiresAt: challenge.expiresAt,
            },
            url,
            req,
          )) as { sent?: boolean; reason?: unknown } | null
          sent = delivery?.sent === true
          reason = delivery?.reason ?? null
        } catch {
          sent = false
        }
        const settled = {
          realmId: context.realmId,
          challengeId: challenge.challengeId,
        }
        if (!sent) {
          // Undelivered: the number keeps its slot and its earlier code; the sender's ask counts.
          await ctx.callUnchecked('website.abandonCustomerOtp', settled, url, req)
          return reason === 'recipientUnreachable'
            ? otpRecipientUnreachable(ctx, url, req)
            : otpUnavailable(ctx, url, req)
        }
        await ctx.callUnchecked('website.confirmCustomerOtpSent', settled, url, req)
      }
      return { status: 202, data: { accepted: true, expiresAt: challenge.expiresAt ?? null } }
    },
  }),
  defineChannelRoute({
    profile: 'customer',
    method: 'POST',
    path: 'auth/session/otp/verify',
    operationId: 'customer.auth.session.otp.verify',
    summary: 'Answer a code: an account signs in with a session, a new number is told to finish.',
    request: { body: otpVerifyBody },
    responses: { '200': envelope },
    handler: (ctx, url, req, _params, request) => verifyOtp(ctx, url, req, request.body, 'cookie'),
  }),
  defineChannelRoute({
    profile: 'customer',
    method: 'POST',
    path: 'auth/token/otp/verify',
    operationId: 'customer.auth.token.otp.verify',
    summary: 'Answer a code: an account signs in with tokens, a new number is told to finish.',
    request: { body: otpVerifyBody },
    responses: { '200': envelope },
    handler: (ctx, url, req, _params, request) => verifyOtp(ctx, url, req, request.body, 'bearer'),
  }),
  defineChannelRoute({
    profile: 'customer',
    method: 'POST',
    path: 'auth/session/otp/complete',
    operationId: 'customer.auth.session.otp.complete',
    summary: 'Open the account a verified phone number asked for, signed in with a session.',
    request: { body: otpCompleteBody },
    responses: { '201': envelope },
    handler: (ctx, url, req, _params, request) => completeOtpSignup(ctx, url, req, request.body, 'cookie'),
  }),
  defineChannelRoute({
    profile: 'customer',
    method: 'POST',
    path: 'auth/token/otp/complete',
    operationId: 'customer.auth.token.otp.complete',
    summary: 'Open the account a verified phone number asked for, signed in with tokens.',
    request: { body: otpCompleteBody },
    responses: { '201': envelope },
    handler: (ctx, url, req, _params, request) => completeOtpSignup(ctx, url, req, request.body, 'bearer'),
  }),
  defineChannelRoute({
    profile: 'customer',
    method: 'POST',
    path: 'auth/token/refresh',
    operationId: 'customer.auth.token.refresh',
    request: { body: schema({ refreshToken: string }, ['refreshToken']) },
    responses: { '200': envelope },
    idempotent: true,
    rateLimit: { action: 'auth.refresh', limit: 60, windowMs: 15 * 60_000 },
    handler: async (ctx, url, req, _params, request) => {
      const key = String(req.headers['idempotency-key'] ?? '').trim()
      if (!key)
        return {
          status: 400,
          error: channelError(ctx, url, req, 'channel_api.idempotencyRequired', {
            messageKey: 'channel_api.error.idempotencyRequired',
          }),
        }
      const refreshToken = String(request.body.refreshToken ?? '')
      /**
       * The tokens are minted by the domain, not here.
       *
       * They have to be derived rather than random so a client whose response
       * was lost can retry and be handed the same pair — the server keeps only
       * digests and cannot look them up again. Deriving them here meant deriving
       * them from what the caller already had, which made the entire future
       * chain computable by anyone who obtained one refresh token. The secret
       * that makes them unguessable lives on the grant, so the derivation lives
       * there too.
       */
      const result = (await ctx.callUnchecked(
        'website.rotateCustomerTokenGrant',
        { refreshDigest: sha256(refreshToken), requestKey: key },
        url,
        req,
      )) as {
        account?: Account
        accessToken?: string
        refreshToken?: string
        accessExpiresAt?: string
        refreshExpiresAt?: string
        reused?: boolean
      } | null
      // A spent token coming back is how a stolen one announces itself. The grant
      // is already revoked by the time we are here; the caller is told the same
      // thing an expired token is told, and learns nothing from the difference.
      if (!result?.account || !result.accessToken || !result.refreshToken)
        return {
          status: 401,
          error: channelError(ctx, url, req, 'channel_api.invalidRefreshToken', {
            messageKey: 'channel_api.error.invalidRefreshToken',
          }),
        }
      return {
        data: {
          customer: publicAccount(result.account),
          tokenType: 'Bearer',
          accessToken: result.accessToken,
          refreshToken: result.refreshToken,
          accessExpiresAt: result.accessExpiresAt,
          refreshExpiresAt: result.refreshExpiresAt,
        },
      }
    },
  }),
  defineChannelRoute({
    profile: 'customer',
    method: 'POST',
    path: 'auth/logout',
    operationId: 'customer.auth.logout',
    auth: 'customer',
    responses: { '200': envelope },
    handler: async (ctx, url, req, _params, request) => {
      const identity = request.identity!
      if (identity.presentation === 'cookie') {
        await ctx.callUnchecked(
          'website.revokeCustomerSession',
          { tokenDigest: sha256(identity.token), reason: 'logout' },
          url,
          req,
        )
        return { data: { loggedOut: true }, headers: { 'set-cookie': cookieHeader(req, '', 0) } }
      }
      await ctx.callUnchecked(
        'website.revokeCustomerTokenGrant',
        { accessDigest: sha256(identity.token), reason: 'logout' },
        url,
        req,
      )
      return { data: { loggedOut: true } }
    },
  }),
  defineChannelRoute({
    profile: 'customer',
    method: 'GET',
    path: 'me',
    operationId: 'customer.me',
    auth: 'customer',
    responses: { '200': envelope },
    capability: { key: 'channel_api.customer_account', action: 'read' },
    handler: (_ctx, _url, _req, _params, request) => ({
      data: { customer: publicAccount(request.identity!.account) },
    }),
  }),
  defineChannelRoute({
    profile: 'customer',
    method: 'PATCH',
    path: 'me/profile',
    operationId: 'customer.me.update',
    auth: 'customer',
    request: { body: schema({ displayName: string }, ['displayName']) },
    responses: { '200': envelope },
    capability: { key: 'channel_api.customer_account', action: 'update' },
    handler: async (ctx, url, req, _params, request) => {
      const result = (await ctx.callUnchecked(
        'website.updateCustomerProfile',
        { accountId: request.identity!.accountId, displayName: request.body.displayName },
        url,
        req,
      )) as { ok?: boolean; account?: Account }
      if (!result.ok || !result.account) return authFailure(ctx, url, req, result)
      return { data: { customer: publicAccount(result.account) } }
    },
  }),
  defineChannelRoute({
    profile: 'customer',
    method: 'POST',
    path: 'auth/password',
    operationId: 'customer.auth.password.change',
    auth: 'customer',
    request: {
      body: schema({ currentPassword: string, newPassword: string }, ['currentPassword', 'newPassword']),
    },
    responses: { '200': envelope },
    rateLimit: { action: 'auth.password', limit: 10, windowMs: 15 * 60_000 },
    handler: async (ctx, url, req, _params, request) => {
      const identity = request.identity!
      const result = (await ctx.callUnchecked(
        'website.changeCustomerPassword',
        {
          accountId: identity.accountId,
          currentPassword: request.body.currentPassword,
          newPassword: request.body.newPassword,
        },
        url,
        req,
      )) as { ok?: boolean; account?: Account }
      if (!result.ok || !result.account) return authFailure(ctx, url, req, result)
      // Every device is signed out; the browser that changed it stays in on a fresh session.
      if (identity.presentation !== 'cookie') return { data: { customer: publicAccount(result.account) } }
      const session = await startCookieSession(ctx, url, req, result.account)
      if (!session) return authFailure(ctx, url, req, {}, 401)
      return {
        data: { customer: publicAccount(result.account), csrfToken: session.csrfToken },
        headers: { 'set-cookie': session.cookie },
      }
    },
  }),
  defineChannelRoute({
    profile: 'customer',
    method: 'POST',
    path: 'auth/password/forgot',
    operationId: 'customer.auth.password.forgot',
    request: { body: forgotBody },
    responses: { '202': envelope },
    rateLimit: { action: 'auth.forgot', limit: 10, windowMs: RESET_WINDOW_MS },
    /**
     * Every visitor hears the same, whether or not the email or phone has an account, has an email
     * to mail, or the company has a message to send: anything else tells a stranger who signs in here.
     */
    handler: async (ctx, url, req, _params, request) => {
      if (!sameOrigin(req))
        return { status: 403, error: channelError(ctx, url, req, 'website.customer.error.originMismatch') }
      const context = await channelRealmContext(ctx, url, req)
      if (!context?.siteId)
        return { status: 404, error: channelError(ctx, url, req, 'website.customer.error.realmUnavailable') }
      const token = randomBytes(32).toString('base64url')
      const reset = (await ctx.callUnchecked(
        'website.requestCustomerPasswordReset',
        {
          id: randomUUID(),
          realmId: context.realmId,
          email: request.body.email,
          phone: request.body.phone,
          tokenDigest: sha256(token),
          rateKey: rateKeyOf(req),
        },
        url,
        req,
      )) as { resetId?: string } | null
      if (reset?.resetId && (await ctx.live(req)).functions['website_customer_mail.mailPasswordReset'])
        await ctx.callUnchecked(
          'website_customer_mail.mailPasswordReset',
          {
            resetId: reset.resetId,
            siteId: context.siteId,
            token,
          },
          url,
          req,
        )
      return { status: 202, data: { accepted: true } }
    },
  }),
  defineChannelRoute({
    profile: 'customer',
    method: 'POST',
    path: 'auth/password/reset',
    operationId: 'customer.auth.password.reset',
    request: { body: resetBody },
    responses: { '200': envelope },
    rateLimit: { action: 'auth.reset', limit: 20, windowMs: RESET_WINDOW_MS },
    handler: async (ctx, url, req, _params, request) => {
      if (!sameOrigin(req))
        return { status: 403, error: channelError(ctx, url, req, 'website.customer.error.originMismatch') }
      const context = await channelRealmContext(ctx, url, req)
      if (!context)
        return { status: 404, error: channelError(ctx, url, req, 'website.customer.error.realmUnavailable') }
      const result = (await ctx.callUnchecked(
        'website.completeCustomerPasswordReset',
        {
          realmId: context.realmId,
          tokenDigest: sha256(String(request.body.token ?? '')),
          password: request.body.password,
        },
        url,
        req,
      )) as { ok?: boolean }
      if (!result.ok) return authFailure(ctx, url, req, result)
      return { data: { reset: true } }
    },
  }),
)
