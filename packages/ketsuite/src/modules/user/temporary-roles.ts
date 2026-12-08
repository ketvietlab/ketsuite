import { defineFn, defineJob, asc, eq, from, lte } from '@ketvietlab/ketjs'
import type { Ctx, FnSpec, Row } from '@ketvietlab/ketjs'
import {
  AUTHORIZATION_EFFECTS,
  assertAssignableRoles,
  abortAuthorization,
  advanceAuthorizationRevision,
  authorizationRevisionOf,
  authorizationTransaction,
  bumpRevision,
  completeOperation,
  effectiveFunctionKeys,
  normalizeAssignmentScope,
  operationReplay,
  recordAuthorizationAudit,
} from './authorization.ts'
import { templateTier } from './access-surfaces.ts'
import { temporaryRoleTime } from './temporary-role-window.ts'

const effects = [...AUTHORIZATION_EFFECTS, 'write:user.TemporaryAssignment']
const refusal = (field: string, code = 'user.error.temporaryConflict') => ({
  ok: false as const,
  errors: [{ field, code }],
})
const stop = (field: string, code?: string): never => abortAuthorization(refusal(field, code))
const output = {
  ok: 'bool',
  id: 'id?',
  version: 'int?',
  revision: 'int?',
  replayed: 'bool?',
  errors: 'json?',
} as const
const commandInput = {
  id: 'id',
  expectedVersion: 'int',
  expectedAuthorizationRevision: 'int',
  idempotencyKey: 'text',
  reason: 'text',
} as const

const reasonOf = (args: Row) => String(args.reason ?? '').trim()
const actorOf = (ctx: Ctx) => String(ctx.actor ?? '')
const authority = async (ctx: Ctx, fn: string, userId: string, roleId?: string) => {
  if (ctx.actor === userId) stop('userId', 'E_SELF_AUTHORIZATION_FORBIDDEN')
  const allowed = ctx.actor ? await effectiveFunctionKeys(ctx, ctx.actor) : []
  if (allowed !== null && !allowed.includes(fn)) stop('id', 'E_AUTHORIZATION_FORBIDDEN')
  if (roleId) {
    const roles = await assertAssignableRoles(ctx, [roleId])
    if (allowed !== null && roles.some((role) => templateTier(ctx, String(role.templateKey)) === 'security'))
      stop('roleId', 'E_SECURITY_ROLE_FORBIDDEN')
  }
}
const deadline = (value: unknown): string | null => {
  const text = String(value ?? '')
  // Require an explicit offset, rather than interpreting a browser's local clock as the server's.
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})$/.test(text)) return null
  const at = Date.parse(text)
  return Number.isFinite(at) ? new Date(at).toISOString() : null
}

const audit = async (
  ctx: Ctx,
  event: 'created' | 'extended' | 'revoked' | 'expired',
  before: Row | null,
  after: Row,
  revision: number,
  reason: string,
  operationId: string,
) =>
  recordAuthorizationAudit(ctx, {
    event: `authorization.temporary.${event}`,
    targetKind: 'temporary-assignment',
    targetId: String(after.id),
    userId: String(after.userId),
    scopeKey: String(after.scopeKey),
    source: String(after.roleId),
    reason,
    before,
    after,
    revision,
    ...(event === 'expired' ? { actorKey: 'system:temporary-role-expiry' } : {}),
    metadata: {
      roleId: after.roleId,
      operationId,
      version: after.version,
      validFrom: after.validFrom,
      validUntil: after.validUntil,
    },
  })

/** Terminalization is CAS protected and audited in the same transaction. */
const expire = async (ctx: Ctx, held: Row, now: string): Promise<boolean> => {
  if (held.state !== 'active' || temporaryRoleTime(held.validUntil) > Date.parse(now)) return false
  const next = { state: 'expired', activeKey: null, endedAt: now, version: Number(held.version) + 1 }
  const changed = await ctx.db.compareAndSet(
    'user.TemporaryAssignment',
    { id: held.id },
    { state: 'active', version: held.version },
    next,
  )
  if (!('dryRun' in changed) && !changed.matched) return false
  const revision = await advanceAuthorizationRevision(ctx)
  await audit(
    ctx,
    'expired',
    held,
    { ...held, ...next },
    revision,
    'Validity deadline reached',
    `expiry:${held.id}:${held.version}`,
  )
  return true
}

export const temporaryRoleFunctions: Record<string, FnSpec> = {
  grantTemporaryRole: defineFn({
    input: {
      id: 'id',
      userId: 'id',
      roleId: 'id',
      scopeKind: 'text',
      companyId: 'id?',
      branchId: 'id?',
      validFrom: 'datetime?',
      validUntil: 'datetime',
      expectedAuthorizationRevision: 'int',
      idempotencyKey: 'text',
      reason: 'text',
    },
    output,
    effects,
    idempotent: true,
    handler: async (ctx, args) => {
      if (!actorOf(ctx)) return refusal('id', 'user.error.temporaryActor')
      if (!reasonOf(args)) return refusal('reason', 'user.error.required')
      if (!String(args.idempotencyKey).trim()) return refusal('idempotencyKey', 'user.error.required')
      const until = deadline(args.validUntil)
      const explicitFrom = args.validFrom ? deadline(args.validFrom) : null
      if (!until || (args.validFrom && !explicitFrom))
        return refusal('validUntil', 'user.error.temporaryWindow')
      const operationId = `temporary:create:${String(args.idempotencyKey).trim()}`
      return authorizationTransaction(ctx, async (tx) => {
        const replay = await operationReplay(tx, operationId, {
          command: 'create',
          actor: ctx.actor,
          ...args,
        })
        if ('conflict' in replay) stop('idempotencyKey')
        if ('replay' in replay && replay.replay) return { ...(replay.result as Row), replayed: true }
        await authority(tx, 'user.grantTemporaryRole', String(args.userId), String(args.roleId))
        const now = new Date().toISOString()
        const validFrom = explicitFrom ?? now
        if (Date.parse(validFrom) >= Date.parse(until) || Date.parse(until) <= Date.parse(now))
          stop('validUntil', 'user.error.temporaryWindow')
        const normalized = await normalizeAssignmentScope(tx, String(args.userId), args)
        const scope = normalized.ok ? normalized.scope : abortAuthorization(normalized)
        const user = (await tx.db.select('user.User', { id: args.userId }))[0]
        if (user?.active !== true || user.accessKind !== 'internal')
          stop('userId', 'user.error.temporaryUser')
        if (!(await tx.db.select('user.Role', { id: args.roleId })).length)
          stop('roleId', 'user.error.roleMissing')
        const T = tx.table('user.TemporaryAssignment')
        if (await tx.db.one(from(T).where(eq(T.id, args.id)))) stop('id')
        const activeKey = JSON.stringify([args.userId, args.roleId, scope.scopeKey])
        const held = await tx.db.one(from(T).where(eq(T.activeKey, activeKey)))
        // A missed worker must not prevent a new lease, or turn it into a resurrection.
        if (held && !(await expire(tx, held, now))) stop('roleId', 'user.error.temporaryDuplicate')
        // Inline expiry may have advanced the revision. The submitted revision still
        // has to match the state observed before that terminalization.
        const expected = Number(args.expectedAuthorizationRevision) + (held ? 1 : 0)
        if ((await authorizationRevisionOf(tx)) !== expected) stop('expectedAuthorizationRevision')
        const revision = (await bumpRevision(tx, expected)) ?? stop('expectedAuthorizationRevision')
        const row = {
          id: args.id,
          userId: args.userId,
          roleId: args.roleId,
          ...scope,
          validFrom,
          validUntil: until,
          state: 'active',
          version: 1,
          activeKey,
          createdBy: actorOf(ctx),
          createdAt: now,
          endedAt: null,
        }
        const inserted = await tx.db.insertIfAbsent('user.TemporaryAssignment', row)
        if (!('dryRun' in inserted) && !inserted.inserted) stop('id')
        await audit(tx, 'created', null, row, revision, reasonOf(args), operationId)
        const result = { ok: true, id: String(args.id), version: 1, revision }
        await completeOperation(tx, operationId, result)
        return result
      })
    },
  }),
  extendTemporaryRole: defineFn({
    input: { ...commandInput, validUntil: 'datetime' },
    output,
    effects,
    idempotent: true,
    handler: (ctx, args) => mutateTemporaryRole(ctx, args, 'extended'),
  }),
  revokeTemporaryRole: defineFn({
    input: commandInput,
    output,
    effects,
    idempotent: true,
    handler: (ctx, args) => mutateTemporaryRole(ctx, args, 'revoked'),
  }),
}

const mutateTemporaryRole = async (ctx: Ctx, args: Row, event: 'extended' | 'revoked') => {
  if (!actorOf(ctx)) return refusal('id', 'user.error.temporaryActor')
  if (!reasonOf(args)) return refusal('reason', 'user.error.required')
  if (!String(args.idempotencyKey).trim()) return refusal('idempotencyKey', 'user.error.required')
  const until = event === 'extended' ? deadline(args.validUntil) : null
  if (event === 'extended' && !until) return refusal('validUntil', 'user.error.temporaryWindow')
  const operationId = `temporary:${event}:${String(args.idempotencyKey).trim()}`
  return authorizationTransaction(ctx, async (tx) => {
    const replay = await operationReplay(tx, operationId, { command: event, actor: ctx.actor, ...args })
    if ('conflict' in replay) stop('idempotencyKey')
    if ('replay' in replay && replay.replay) return { ...(replay.result as Row), replayed: true }
    const held = (await tx.db.select('user.TemporaryAssignment', { id: args.id }))[0]
    const now = new Date().toISOString()
    if (held?.state !== 'active' || Number(held.version) !== Number(args.expectedVersion)) stop('id')
    await authority(
      tx,
      event === 'extended' ? 'user.extendTemporaryRole' : 'user.revokeTemporaryRole',
      String(held.userId),
      event === 'extended' ? String(held.roleId) : undefined,
    )
    if (temporaryRoleTime(held.validUntil) <= Date.parse(now)) stop('id', 'user.error.temporaryEnded')
    if (event === 'extended') {
      if (
        !Number.isFinite(temporaryRoleTime(held.validFrom)) ||
        !Number.isFinite(temporaryRoleTime(held.validUntil)) ||
        temporaryRoleTime(held.validFrom) >= temporaryRoleTime(held.validUntil) ||
        Date.parse(until!) <= temporaryRoleTime(held.validUntil)
      )
        stop('validUntil', 'user.error.temporaryWindow')
      const normalized = await normalizeAssignmentScope(tx, String(held.userId), held)
      if (!normalized.ok) abortAuthorization(normalized)
    }
    const revision =
      (await bumpRevision(tx, Number(args.expectedAuthorizationRevision))) ??
      stop('expectedAuthorizationRevision')
    const next =
      event === 'extended'
        ? { validUntil: until, version: Number(held.version) + 1 }
        : { state: 'revoked', activeKey: null, endedAt: now, version: Number(held.version) + 1 }
    const changed = await tx.db.compareAndSet(
      'user.TemporaryAssignment',
      { id: args.id },
      { state: 'active', version: args.expectedVersion },
      next,
    )
    if (!('dryRun' in changed) && !changed.matched) stop('expectedVersion')
    await audit(tx, event, held, { ...held, ...next }, revision, reasonOf(args), operationId)
    const result = { ok: true, id: String(args.id), version: next.version, revision }
    await completeOperation(tx, operationId, result)
    return result
  })
}

export const reconcileTemporaryRoles = async (ctx: Ctx) => {
  const T = ctx.table('user.TemporaryAssignment')
  const now = new Date().toISOString()
  const due = await ctx.db.all(
    from(T)
      .where(eq(T.state, 'active'), lte(T.validUntil, now))
      .orderBy(asc(T.validUntil), asc(T.id))
      .limit(100),
  )
  for (const row of due) await ctx.tx((tx) => expire(tx, row, now))
}

export const temporaryRoleJobs = {
  expireTemporaryRoles: defineJob({
    input: {},
    crossCompany: true,
    idempotent: true,
    schedule: { every: '1m' },
    effects,
    handler: reconcileTemporaryRoles,
  }),
}
