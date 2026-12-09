import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ServeContext } from '@ketvietlab/ketjs'
import { routes } from '../packages/ketsuite/src/modules/user_backend/routes.ts'

// A gateway login: the request carries a verified identity, but no KetJS cookie session.
const contextFor = (identity: { userId: string } | null): ServeContext =>
  ({
    requestIdentityOf: async () => identity,
    sessionsOf: async () => ({ of: async () => null, store: { listUser: async () => [] } }),
    callUnchecked: async () => null,
    translate: () => (key: string) => key,
    localeOf: () => 'vi',
  }) as unknown as ServeContext

type Reply = { status?: number } | Response

const get = async (ctx: ServeContext): Promise<Reply> =>
  (await (routes['/admin/profile'] as unknown as (c: ServeContext) => (u: URL, r: never) => Promise<Reply>)(
    ctx,
  )(new URL('http://tenant.example/admin/profile'), { method: 'GET', headers: {} } as never)) as Reply

test('/admin/profile: a gateway identity without a cookie session is looked up and not answered 401', async () => {
  let looked = ''
  const ctx = contextFor({ userId: 'u-admin' }) as unknown as { callUnchecked: unknown }
  ctx.callUnchecked = async (_name: string, args: { id: string }) => {
    looked = args.id
    return { id: 'u-admin', login: 'admin', name: 'Tenant administrator', accessKind: 'internal' }
  }
  // The page shell needs the whole app, so it may throw past the identity check; that is the point
  // here. The profile screen's own output is covered by user-profile-form-screen.test.tsx.
  const outcome = await get(ctx as unknown as ServeContext).catch((error: unknown) => error)
  assert.equal(looked, 'u-admin', 'the profile is read for the request identity')
  assert.ok(
    outcome instanceof Error || (outcome as { status?: number }).status !== 401,
    'the identity check is passed',
  )
})

test('/admin/profile: no identity at all is still 401', async () => {
  const response = await get(contextFor(null))
  assert.equal((response as { status?: number }).status, 401)
})
