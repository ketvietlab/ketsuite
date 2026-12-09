import type { FnSpec } from '@ketvietlab/ketjs'

/** A module whose functions another module wraps with effects of its own. */
export type WrappedModule = {
  functions: Record<string, FnSpec>
  name?: string
  depends?: readonly string[]
  optional?: readonly string[]
}

/** The module's optional list, plus every module the wrapped functions' effects reach beyond its dependencies. */
export function reachedModules(module: WrappedModule, specs: FnSpec[]) {
  const known = new Set([module.name, ...(module.depends ?? []), ...(module.optional ?? [])])
  const reached = specs.flatMap((spec) =>
    (spec.effects ?? []).map((effect) => String(effect).split(':')[1]?.split('.')[0] ?? ''),
  )
  return [...new Set([...(module.optional ?? []), ...reached.filter((name) => name && !known.has(name))])]
}
