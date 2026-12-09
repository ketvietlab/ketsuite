import { randomBytes, timingSafeEqual } from 'node:crypto'
import { and, asc, defineJob, deleteFrom, desc, eq, from, inArray, isNull, lt, or } from '@ketvietlab/ketjs'
import type { Ctx, FnSpec, JobSpec, Row } from '@ketvietlab/ketjs'
import { normalizePhone, phoneKey } from '../../phone.ts'
import {
  accountByPhone,
  accountView,
  claimRateSlot,
  digest,
  invalid,
  phoneEmailKey,
  releaseRateSlot,
  validPassword,
} from './customer.ts'
import { hashCustomerPassword } from './customer-password.ts'

/**
 * Signing in, or opening an account, with a code sent to the phone number.
 *
 * A visitor types a number first and is told what comes next: a password when the number already
 * signs in to an account of this realm, a code otherwise. The code can also sign an existing
 * customer in. A code opens a challenge; its first right answer spends it, and for a new number
 * hands back a completion token that opens the account once, with a name and a password.
 *
 * The code itself is drawn and delivered by the caller and never stored: only a salted digest is.
 * Limits apply per number and per sender, so neither a script nor a grudge fills someone's phone,
 * and a challenge takes a handful of wrong answers before it is spent.
 */

/** How long a sent code is good for. */
export const OTP_TTL_MS = 5 * 60 * 1000
/** Wrong answers a challenge takes before it is spent. */
export const OTP_MAX_ATTEMPTS = 5
/** Codes one number may be sent in {@link OTP_REQUEST_WINDOW_MS}. */
export const OTP_REQUESTS_PER_PHONE = 5
/** Codes one sender may ask for in {@link OTP_REQUEST_WINDOW_MS}, across numbers. */
export const OTP_REQUESTS_PER_SENDER = 20
export const OTP_REQUEST_WINDOW_MS = 60 * 60 * 1000
/** How long an answered signup challenge waits for its name and password. */
export const OTP_COMPLETION_TTL_MS = 10 * 60 * 1000
const CHECK_LIMIT = 30
const VERIFY_LIMIT = 30
const CHECK_WINDOW_MS = 15 * 60 * 1000
const CODE = /^\d{6}$/

const codeDigestOf = (salt: string, code: string): string => digest(`${salt}\n${code}`)
const sameDigest = (a: string, b: string): boolean => {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}
const rateKeyOf = (value: unknown): string => String(value ?? 'anonymous').slice(0, 256)

const activeRealm = async (ctx: Ctx, realmId: unknown): Promise<Row | null> => {
  const realm = (await ctx.db.select('website.CustomerRealm', { id: realmId }))[0]
  return realm?.active === true ? realm : null
}

/** Partners still carry the numbers staff typed, so look under every spelling of the key. */
const phoneSpellings = (key: string): string[] => {
  const spellings = new Set([key])
  if (key.startsWith('+84')) {
    spellings.add(`84${key.slice(3)}`)
    spellings.add(`0${key.slice(3)}`)
  } else if (key.startsWith('+')) spellings.add(key.slice(1))
  return [...spellings]
}

/**
 * The partner a new account for this number should join: the one active partner with the number
 * that no customer account holds yet. None, or several to choose between, and the account gets a
 * partner of its own — picking one of several would hand a stranger someone else's orders.
 */
const partnerForPhone = async (ctx: Ctx, phone: string): Promise<Row | null> => {
  const P = ctx.table('partner.Partner')
  const rows = (await ctx.db.all(
    from(P).where(and(inArray(P.phone, phoneSpellings(phone)), eq(P.active, true))),
  )) as Row[]
  const Account = ctx.table('website.CustomerAccount')
  const free: Row[] = []
  for (const row of rows) {
    if (phoneKey(row.phone) !== phone) continue
    if (await ctx.db.one(from(Account).where(eq(Account.partnerId, row.id)))) continue
    free.push(row)
  }
  return free.length === 1 ? free[0]! : null
}

/** The number's open challenge, or else its newest one, which says why there is none open. */
const latestChallenge = async (ctx: Ctx, realmId: unknown, phone: string): Promise<Row | null> => {
  const C = ctx.table('website.CustomerOtpChallenge')
  const newest = (open: boolean) =>
    ctx.db.one(
      from(C)
        .where(
          eq(C.realmId, realmId),
          eq(C.phoneNormalized, phone),
          // A code still on its way is no code yet: the one before it keeps answering.
          or(isNull(C.pendingSend), eq(C.pendingSend, false)),
          ...(open ? [isNull(C.spentAt)] : []),
        )
        .orderBy(desc(C.createdAt), desc(C.id))
        .limit(1),
    )
  return (await newest(true)) ?? (await newest(false))
}

const otpRateEffects = ['read:website.CustomerAuthRateLimit', 'write:website.CustomerAuthRateLimit'] as const

/**
 * An account with no password yet: one brought over from the storefront it replaces, which keeps
 * its number, name and partner but not the old password. Its owner proves the number by code and
 * sets a password on that same account.
 */
const hasPassword = async (ctx: Ctx, accountId: unknown): Promise<boolean> =>
  (await ctx.db.select('website.CustomerCredential', { accountId })).length > 0

/** How long a lapsed code, or completion token, is kept to tell a late answer it lapsed. */
export const OTP_RETENTION_MS = 24 * 60 * 60 * 1000
/** The most rows one sweep removes, so a backlog never holds the database for long. */
export const OTP_PRUNE_BATCH = 500

/**
 * Remove challenges a day past both their code and their completion token, and rate meters a day
 * past their window, at most `limit` of each. A challenge still waiting for its send lapses like
 * any other and goes the same way.
 */
export const pruneCustomerOtp = async (ctx: Ctx, limit?: unknown): Promise<number> => {
  const bound = Math.min(Math.max(Math.trunc(Number(limit) || OTP_PRUNE_BATCH), 1), OTP_PRUNE_BATCH)
  const cutoff = new Date(Date.now() - OTP_RETENTION_MS).toISOString()
  const C = ctx.table('website.CustomerOtpChallenge')
  const lapsed = await ctx.db.all(
    from(C)
      .select(C.id)
      .where(lt(C.expiresAt, cutoff), or(isNull(C.completionExpiresAt), lt(C.completionExpiresAt, cutoff)))
      .orderBy(asc(C.expiresAt), asc(C.id))
      .limit(bound),
  )
  const ids = lapsed.map((row) => String(row.id))
  const removed = ids.length ? (await ctx.db.del(deleteFrom(C).where(inArray(C.id, ids)))).changes : 0
  const meterCutoff = new Date(Date.now() - OTP_REQUEST_WINDOW_MS - OTP_RETENTION_MS).toISOString()
  const M = ctx.table('website.CustomerAuthRateLimit')
  const stale = await ctx.db.all(
    from(M)
      .select(M.id)
      .where(lt(M.windowStartedAt, meterCutoff))
      .orderBy(asc(M.windowStartedAt))
      .limit(bound),
  )
  const meters = stale.map((row) => String(row.id))
  const cleared = meters.length ? (await ctx.db.del(deleteFrom(M).where(inArray(M.id, meters)))).changes : 0
  return Number(removed ?? 0) + Number(cleared ?? 0)
}

/** The sweep, every quarter hour; the tables are shared, so one run serves every company. */
export const customerOtpJobs: Record<string, JobSpec> = {
  sweepCustomerOtp: defineJob({
    input: {},
    idempotent: true,
    crossCompany: true,
    schedule: { every: '15m' },
    effects: [
      'read:website.CustomerOtpChallenge',
      'write:website.CustomerOtpChallenge',
      'read:website.CustomerAuthRateLimit',
      'write:website.CustomerAuthRateLimit',
    ],
    handler: async (ctx) => {
      await pruneCustomerOtp(ctx)
    },
  }),
}

export const customerOtpFunctions: Record<string, FnSpec> = {
  /**
   * What a number signs in with here: its password, or a code — that opens an account for a new
   * number, and lets an account that has no password yet set one.
   */
  checkCustomerPhone: {
    anonymous: true,
    exposure: 'internal',
    input: { realmId: 'id', phone: 'text', rateKey: 'text?' },
    output: { ok: 'bool', phone: 'text?', nextStep: 'text?', errors: 'json?' },
    effects: [
      'read:website.CustomerRealm',
      'read:website.CustomerAccount',
      'read:website.CustomerCredential',
      ...otpRateEffects,
    ],
    handler: async (ctx: Ctx, args) => {
      const realm = await activeRealm(ctx, args.realmId)
      if (!realm) return invalid('realm', 'website.customer.error.realmUnavailable')
      const phone = normalizePhone(args.phone)
      if (!phone) return invalid('phone', 'website.customer.error.invalidPhone')
      if (
        !(await claimRateSlot(
          ctx,
          String(realm.id),
          'phone-check',
          rateKeyOf(args.rateKey),
          CHECK_LIMIT,
          CHECK_WINDOW_MS,
          new Date(),
        ))
      )
        return invalid('phone', 'website.customer.error.rateLimit')
      const account = await accountByPhone(ctx, realm.id, phone)
      if (account)
        return { ok: true, phone, nextStep: (await hasPassword(ctx, account.id)) ? 'password' : 'otp' }
      if (realm.selfSignup === false) return invalid('phone', 'website.customer.error.signupClosed')
      return { ok: true, phone, nextStep: 'otp' }
    },
  },

  /**
   * Open a challenge for a code the caller drew and is about to send. It stays aside until the
   * caller confirms the send ({@link confirmCustomerOtpSent}), which spends every earlier code for
   * the number, or abandons it ({@link abandonCustomerOtp}). A number whose account is closed is answered like any other and
   * gets no challenge, so the caller sends nothing and the visitor learns nothing.
   */
  requestCustomerOtp: {
    anonymous: true,
    exposure: 'internal',
    input: { id: 'id', realmId: 'id', phone: 'text', code: 'text', rateKey: 'text?' },
    output: {
      ok: 'bool',
      challengeId: 'id?',
      phone: 'text?',
      purpose: 'text?',
      expiresAt: 'datetime?',
      errors: 'json?',
    },
    effects: [
      'read:website.CustomerRealm',
      'read:website.CustomerAccount',
      'read:website.CustomerCredential',
      'read:website.CustomerOtpChallenge',
      'write:website.CustomerOtpChallenge',
      ...otpRateEffects,
    ],
    handler: async (ctx: Ctx, args) => {
      const realm = await activeRealm(ctx, args.realmId)
      if (!realm) return invalid('realm', 'website.customer.error.realmUnavailable')
      const phone = normalizePhone(args.phone)
      if (!phone) return invalid('phone', 'website.customer.error.invalidPhone')
      const code = String(args.code ?? '')
      if (!CODE.test(code)) return invalid('code', 'website.customer.error.invalidRequest')
      const account = await accountByPhone(ctx, realm.id, phone)
      if (!account && realm.selfSignup === false)
        return invalid('phone', 'website.customer.error.signupClosed')
      const now = new Date()
      if (
        !(await claimRateSlot(
          ctx,
          String(realm.id),
          'otp-request',
          rateKeyOf(args.rateKey),
          OTP_REQUESTS_PER_SENDER,
          OTP_REQUEST_WINDOW_MS,
          now,
        )) ||
        !(await claimRateSlot(
          ctx,
          String(realm.id),
          'otp-request-phone',
          phone,
          OTP_REQUESTS_PER_PHONE,
          OTP_REQUEST_WINDOW_MS,
          now,
        ))
      )
        return invalid('phone', 'website.customer.error.rateLimit')
      const expiresAt = new Date(now.getTime() + OTP_TTL_MS).toISOString()
      if (account && account.status !== 'active') return { ok: true, phone, expiresAt }
      // `claim`: the account is there but has no password, so the code leads to setting one.
      const purpose = !account ? 'signup' : (await hasPassword(ctx, account.id)) ? 'login' : 'claim'
      const salt = randomBytes(16).toString('hex')
      // Opened as not yet sent: the earlier code stays good until the channel says this one went.
      const stamp = now.toISOString()
      await ctx.db.insert('website.CustomerOtpChallenge', {
        id: args.id,
        realmId: realm.id,
        phoneNormalized: phone,
        purpose,
        codeSalt: salt,
        codeDigest: codeDigestOf(salt, code),
        failedAttempts: 0,
        createdAt: stamp,
        expiresAt,
        spentAt: null,
        verifiedAt: null,
        completionDigest: null,
        completionExpiresAt: null,
        completedAt: null,
        pendingSend: true,
      })
      return { ok: true, challengeId: args.id, phone, purpose, expiresAt }
    },
  },

  /**
   * The channel delivered a challenge's code: it becomes the number's code, and every earlier one
   * is spent. A challenge already confirmed, abandoned or swept answers `ok: false`.
   */
  confirmCustomerOtpSent: {
    anonymous: true,
    exposure: 'internal',
    input: { realmId: 'id', challengeId: 'id' },
    output: { ok: 'bool' },
    effects: ['read:website.CustomerOtpChallenge', 'write:website.CustomerOtpChallenge'],
    handler: async (ctx: Ctx, args) =>
      ctx.tx(async (tx) => {
        const held = (await tx.db.select('website.CustomerOtpChallenge', { id: args.challengeId }))[0]
        if (!held || held.realmId !== args.realmId || held.pendingSend !== true) return { ok: false }
        const stamp = new Date().toISOString()
        for (const open of await tx.db.select('website.CustomerOtpChallenge', {
          realmId: held.realmId,
          phoneNormalized: held.phoneNormalized,
        }))
          if (open.id !== held.id && !open.spentAt && open.pendingSend !== true)
            await tx.db.update('website.CustomerOtpChallenge', { id: open.id }, { spentAt: stamp })
        await tx.db.update('website.CustomerOtpChallenge', { id: held.id }, { pendingSend: false })
        return { ok: true }
      }),
  },

  /**
   * The channel could not deliver a challenge's code. The challenge goes, and so does the number's
   * slot it took: a channel that is down must not use up a number's codes for the hour. The
   * sender's slot stays taken, so a script cannot ask without limit while the channel fails.
   */
  abandonCustomerOtp: {
    anonymous: true,
    exposure: 'internal',
    input: { realmId: 'id', challengeId: 'id' },
    output: { ok: 'bool' },
    effects: ['read:website.CustomerOtpChallenge', 'write:website.CustomerOtpChallenge', ...otpRateEffects],
    handler: async (ctx: Ctx, args) => {
      const held = (await ctx.db.select('website.CustomerOtpChallenge', { id: args.challengeId }))[0]
      if (!held || held.realmId !== args.realmId || held.pendingSend !== true) return { ok: false }
      const C = ctx.table('website.CustomerOtpChallenge')
      const { changes } = await ctx.db.del(
        deleteFrom(C).where(eq(C.id, held.id), eq(C.pendingSend, true), isNull(C.spentAt)),
      )
      // Confirmed or abandoned meanwhile: the slot is not this caller's to give back.
      if (!changes) return { ok: false }
      await releaseRateSlot(
        ctx,
        String(held.realmId),
        'otp-request-phone',
        String(held.phoneNormalized),
        OTP_REQUEST_WINDOW_MS,
        new Date(String(held.createdAt)),
      )
      return { ok: true }
    },
  },

  /** Sweep codes and completion tokens long past use: see {@link pruneCustomerOtp}. */
  pruneCustomerOtp: {
    anonymous: true,
    exposure: 'internal',
    input: { limit: 'int?' },
    output: { removed: 'int' },
    effects: [
      'read:website.CustomerOtpChallenge',
      'write:website.CustomerOtpChallenge',
      'read:website.CustomerAuthRateLimit',
      'write:website.CustomerAuthRateLimit',
    ],
    handler: async (ctx: Ctx, args) => ({ removed: await pruneCustomerOtp(ctx, args.limit) }),
  },

  /**
   * Answer the number's newest challenge. A right answer for an account signs it in; for a new
   * number, or an account with no password yet, it keeps the digest of the completion token the
   * caller hands the visitor.
   */
  verifyCustomerOtp: {
    anonymous: true,
    exposure: 'internal',
    input: { realmId: 'id', phone: 'text', code: 'text', completionDigest: 'text', rateKey: 'text?' },
    output: {
      ok: 'bool',
      purpose: 'text?',
      account: 'json?',
      completionExpiresAt: 'datetime?',
      errors: 'json?',
    },
    effects: [
      'read:website.CustomerRealm',
      'read:website.CustomerAccount',
      'write:website.CustomerAccount',
      'read:website.CustomerOtpChallenge',
      'write:website.CustomerOtpChallenge',
      ...otpRateEffects,
    ],
    handler: async (ctx: Ctx, args) => {
      const realm = await activeRealm(ctx, args.realmId)
      if (!realm) return invalid('realm', 'website.customer.error.realmUnavailable')
      const phone = normalizePhone(args.phone)
      if (!phone) return invalid('phone', 'website.customer.error.invalidPhone')
      const now = new Date()
      if (
        !(await claimRateSlot(
          ctx,
          String(realm.id),
          'otp-verify',
          rateKeyOf(args.rateKey),
          VERIFY_LIMIT,
          CHECK_WINDOW_MS,
          now,
        ))
      )
        return invalid('code', 'website.customer.error.rateLimit')
      const code = String(args.code ?? '').trim()
      return ctx.tx(async (tx) => {
        const challenge = await latestChallenge(tx, realm.id, phone)
        if (!challenge) return invalid('code', 'website.customer.error.otpExpired')
        if (challenge.spentAt)
          return invalid(
            'code',
            Number(challenge.failedAttempts) >= OTP_MAX_ATTEMPTS
              ? 'website.customer.error.otpAttempts'
              : 'website.customer.error.otpExpired',
          )
        const stamp = now.toISOString()
        if (String(challenge.expiresAt) <= stamp) {
          await tx.db.update('website.CustomerOtpChallenge', { id: challenge.id }, { spentAt: stamp })
          return invalid('code', 'website.customer.error.otpExpired')
        }
        const right =
          CODE.test(code) &&
          sameDigest(codeDigestOf(String(challenge.codeSalt), code), String(challenge.codeDigest))
        if (!right) {
          const failures = Number(challenge.failedAttempts) + 1
          const spent = failures >= OTP_MAX_ATTEMPTS
          // Counted against the value read, so two wrong answers at once cannot share one try.
          const changed = await tx.db.compareAndSet(
            'website.CustomerOtpChallenge',
            { id: challenge.id },
            { failedAttempts: challenge.failedAttempts, spentAt: null },
            { failedAttempts: failures, ...(spent ? { spentAt: stamp } : {}) },
          )
          const counted = 'dryRun' in changed || changed.matched
          return invalid(
            'code',
            spent || !counted ? 'website.customer.error.otpAttempts' : 'website.customer.error.otpInvalid',
          )
        }
        const login = challenge.purpose === 'login'
        const spent = await tx.db.compareAndSet(
          'website.CustomerOtpChallenge',
          { id: challenge.id },
          { spentAt: null },
          {
            spentAt: stamp,
            verifiedAt: stamp,
            ...(login
              ? {}
              : {
                  completionDigest: String(args.completionDigest),
                  completionExpiresAt: new Date(now.getTime() + OTP_COMPLETION_TTL_MS).toISOString(),
                }),
          },
        )
        if (!('dryRun' in spent) && !spent.matched)
          return invalid('code', 'website.customer.error.otpExpired')
        if (!login) {
          return {
            ok: true,
            purpose: challenge.purpose === 'claim' ? 'claim' : 'signup',
            completionExpiresAt: new Date(now.getTime() + OTP_COMPLETION_TTL_MS).toISOString(),
          }
        }
        const account = await accountByPhone(tx, realm.id, phone)
        const locked = account?.lockedUntil && new Date(String(account.lockedUntil)) > now
        if (account?.status !== 'active' || locked)
          return invalid('code', 'website.customer.error.otpExpired')
        await tx.db.update(
          'website.CustomerAccount',
          { id: account.id },
          { failedLoginCount: 0, lockedUntil: null, lastLoginAt: stamp },
        )
        return {
          ok: true,
          purpose: 'login',
          account: accountView({ ...account, failedLoginCount: 0, lockedUntil: null }),
        }
      })
    },
  },

  /**
   * Open the account a verified number asked for, with its name and password. It joins the partner
   * already on file for the number when there is exactly one free to join, so a customer the shop
   * already knows keeps their orders, and gets a partner of its own otherwise.
   *
   * For an account that has no password yet (`claim`), the password goes on that account: no
   * second account, and the partner it holds stays. A name, if given, replaces the one on file.
   */
  completeCustomerOtpSignup: {
    anonymous: true,
    exposure: 'internal',
    input: { realmId: 'id', completionDigest: 'text', displayName: 'text?', password: 'text' },
    output: {
      ok: 'bool',
      account: 'json?',
      joinedPartner: 'bool?',
      claimed: 'bool?',
      errors: 'json?',
    },
    effects: [
      'read:website.CustomerRealm',
      'read:website.CustomerAccount',
      'write:website.CustomerAccount',
      'read:website.CustomerCredential',
      'write:website.CustomerCredential',
      'read:website.CustomerOtpChallenge',
      'write:website.CustomerOtpChallenge',
      'read:partner.Partner',
      'write:partner.Partner',
    ],
    handler: async (ctx: Ctx, args) => {
      const realm = await activeRealm(ctx, args.realmId)
      if (!realm) return invalid('realm', 'website.customer.error.realmUnavailable')
      const displayName = String(args.displayName ?? '').trim()
      if (displayName.length > 200) return invalid('displayName', 'website.customer.error.invalidName')
      if (!validPassword(args.password)) return invalid('password', 'website.customer.error.invalidPassword')
      const now = new Date().toISOString()
      const challengeOf = async (c: Ctx): Promise<Row | null> => {
        const challenge = (
          await c.db.select('website.CustomerOtpChallenge', {
            completionDigest: String(args.completionDigest),
          })
        )[0]
        return challenge &&
          challenge.realmId === realm.id &&
          (challenge.purpose === 'signup' || challenge.purpose === 'claim') &&
          challenge.verifiedAt &&
          !challenge.completedAt &&
          String(challenge.completionExpiresAt ?? '') > now
          ? challenge
          : null
      }
      // The token is checked before the password is hashed, so a caller without one cannot make the
      // server hash on demand; and the name before the token is spent, so it can be given again.
      const pending = await challengeOf(ctx)
      if (!pending) return invalid('token', 'website.customer.error.verificationExpired')
      if (pending.purpose === 'signup') {
        if (realm.selfSignup === false) return invalid('realm', 'website.customer.error.signupClosed')
        if (!displayName) return invalid('displayName', 'website.customer.error.invalidName')
      }
      const passwordHash = await hashCustomerPassword(String(args.password))
      return ctx.tx(async (tx) => {
        const challenge = await challengeOf(tx)
        if (!challenge || challenge.id !== pending.id)
          return invalid('token', 'website.customer.error.verificationExpired')
        const claimed = await tx.db.compareAndSet(
          'website.CustomerOtpChallenge',
          { id: challenge.id },
          { completedAt: null },
          { completedAt: now },
        )
        if (!('dryRun' in claimed) && !claimed.matched)
          return invalid('token', 'website.customer.error.verificationExpired')
        const phone = String(challenge.phoneNormalized)
        if (challenge.purpose === 'claim') {
          const held = await accountByPhone(tx, realm.id, phone)
          if (held?.status !== 'active') return invalid('token', 'website.customer.error.verificationExpired')
          // Conditioned on there being none, so a password set meanwhile is not replaced by a code.
          const set = await tx.db.insertIfAbsent('website.CustomerCredential', {
            id: String(held.id),
            accountId: held.id,
            passwordHash,
            changedAt: now,
          })
          if (!('dryRun' in set) && !set.inserted)
            return invalid('token', 'website.customer.error.verificationExpired')
          await tx.db.update(
            'website.CustomerAccount',
            { id: held.id },
            {
              ...(displayName ? { displayName } : {}),
              failedLoginCount: 0,
              lockedUntil: null,
              lastLoginAt: now,
            },
          )
          const account = (await tx.db.select('website.CustomerAccount', { id: held.id }))[0]!
          return { ok: true, account: accountView(account), joinedPartner: false, claimed: true }
        }
        if (await accountByPhone(tx, realm.id, phone))
          return invalid('phone', 'website.customer.error.phoneInUse')
        const accountId = `customer-${digest(`${String(realm.id)}\n${phoneEmailKey(phone)}`).slice(0, 32)}`
        const known = await partnerForPhone(tx, phone)
        const partnerId = known ? String(known.id) : `${accountId}:partner`
        if (!known)
          await tx.db.insertIfAbsent('partner.Partner', {
            id: partnerId,
            kind: 'person',
            name: displayName,
            parentId: null,
            vat: null,
            ref: null,
            email: null,
            phone,
            lang: null,
            active: true,
          })
        const inserted = await tx.db.insertIfAbsent('website.CustomerAccount', {
          id: accountId,
          realmId: realm.id,
          partnerId,
          email: '',
          emailNormalized: phoneEmailKey(phone),
          phone,
          phoneNormalized: phone,
          displayName,
          status: 'active',
          emailVerifiedAt: null,
          securityVersion: 0,
          failedLoginCount: 0,
          lockedUntil: null,
          lastLoginAt: now,
        })
        if (!('dryRun' in inserted) && !inserted.inserted)
          return invalid('phone', 'website.customer.error.phoneInUse')
        await tx.db.insert('website.CustomerCredential', {
          id: accountId,
          accountId,
          passwordHash,
          changedAt: now,
        })
        const account = (await tx.db.select('website.CustomerAccount', { id: accountId }))[0]!
        return { ok: true, account: accountView(account), joinedPartner: Boolean(known) }
      })
    },
  },
}

/**
 * Let a second site sign customers in to the realm of a first, so one account works on both:
 * a brand that runs two storefronts over one customer base. The second site's own realm, if it
 * had one, stops answering for it; its accounts stay where they are.
 */
export const shareCustomerRealm = async (
  ctx: Ctx,
  input: { siteId: string; withSiteId: string; leaveAccounts?: boolean },
): Promise<{ ok: true; realmId: string } | ReturnType<typeof invalid>> => {
  if (input.siteId === input.withSiteId) return invalid('withSiteId', 'website.customer.error.sameSite')
  const Site = ctx.table('website.Site')
  if (!(await ctx.db.one(from(Site).where(eq(Site.id, input.siteId)))))
    return invalid('siteId', 'website.customer.error.siteNotFound')
  const Link = ctx.table('website.CustomerRealmSite')
  const source = await ctx.db.one(from(Link).where(eq(Link.siteId, input.withSiteId), eq(Link.active, true)))
  if (!source) return invalid('withSiteId', 'website.customer.error.realmUnavailable')
  const realmId = String(source.realmId)
  const held = await ctx.db.one(from(Link).where(eq(Link.siteId, input.siteId)))
  if (held) {
    if (held.realmId === realmId && held.active === true) return { ok: true, realmId }
    // Its customers would stop signing in on it, so moving a site off a realm that has accounts
    // takes saying so.
    const Account = ctx.table('website.CustomerAccount')
    if (
      held.realmId !== realmId &&
      input.leaveAccounts !== true &&
      (await ctx.db.one(from(Account).where(eq(Account.realmId, held.realmId)).limit(1)))
    )
      return invalid('siteId', 'website.customer.error.realmHasAccounts')
    await ctx.db.update(
      'website.CustomerRealmSite',
      { id: held.id },
      { realmId, primary: false, active: true },
    )
    return { ok: true, realmId }
  }
  await ctx.db.insert('website.CustomerRealmSite', {
    id: `site:${ctx.scope.company ?? 'default'}:${input.siteId}`,
    realmId,
    siteId: input.siteId,
    primary: false,
    active: true,
  })
  return { ok: true, realmId }
}

export const shareCustomerRealmEffects = [
  'read:website.Site',
  'read:website.CustomerAccount',
  'read:website.CustomerRealmSite',
  'write:website.CustomerRealmSite',
] as const

/** Staff: have a site sign customers in to another site's realm. See {@link shareCustomerRealm}. */
customerOtpFunctions.shareCustomerRealm = {
  input: { siteId: 'id', withSiteId: 'id', leaveAccounts: 'bool?' },
  output: { ok: 'bool', realmId: 'text?', errors: 'json?' },
  effects: [...shareCustomerRealmEffects],
  handler: (ctx: Ctx, args) =>
    shareCustomerRealm(ctx, {
      siteId: String(args.siteId),
      withSiteId: String(args.withSiteId),
      leaveAccounts: args.leaveAccounts === true,
    }),
}
