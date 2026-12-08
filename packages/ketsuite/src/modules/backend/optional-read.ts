import type { Route, ServeContext } from '@ketvietlab/ketjs'

/**
 * Whether this viewer may call `fn` here: the deployment composes it and the viewer is allowed it.
 * `allows` says yes to every name for an unrestricted viewer, composed or not, so alone it would
 * offer a module that is not there. A context read passes the request's live manifest
 * (`ctx.live(req)`); `optionalRead` passes the composed one.
 */
export const mayCall =
  (
    ctx: Pick<ServeContext, 'allows'>,
    manifest: { functions?: Readonly<Record<string, unknown>> },
    url: URL,
    req: Parameters<Route>[1],
  ) =>
  async (fn: string): Promise<boolean> =>
    Boolean(manifest.functions?.[fn]) && (await ctx.allows(fn, url, req))

/**
 * Optional enrichment must not turn a permitted collection into a denied request. A function the
 * deployment does not compose reads as the fallback too (see `mayCall`).
 */
export async function optionalRead<T>(
  ctx: ServeContext,
  fn: string,
  input: Record<string, unknown>,
  url: URL,
  req: Parameters<Route>[1],
  fallback: T,
): Promise<T> {
  if (!(await mayCall(ctx, ctx.manifest, url, req)(fn))) return fallback
  return ctx.call(fn, input, url, req) as Promise<T>
}
