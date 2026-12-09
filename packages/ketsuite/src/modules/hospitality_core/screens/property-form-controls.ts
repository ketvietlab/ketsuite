import type { Route, ServeContext } from '@ketvietlab/ketjs'
import { propertyFormRelationConfigs } from './shared.tsx'
import type { PropertyAddressOptions, PropertyFormValues, PolicyRow, BranchChoice } from './shared.tsx'

/** Native server forms use real SSR joints; recordIsland placeholders belong only to record runtimes. */
export async function propertyFormControls(
  ctx: ServeContext,
  url: URL,
  req: Parameters<Route>[1],
  values: PropertyFormValues,
  policies: readonly PolicyRow[],
  branches: readonly BranchChoice[],
  editable: boolean,
  address: PropertyAddressOptions,
) {
  const configs = propertyFormRelationConfigs(
    ctx.translate(ctx.localeOf(url, req)),
    values,
    policies,
    branches,
    url.pathname + url.search,
    editable,
    address,
  )
  return Object.fromEntries(
    await Promise.all(
      Object.entries(configs).map(async ([name, props]) => [
        name,
        await ctx.joint(url, req, 'backend:relation.select', props),
      ]),
    ),
  )
}
