import type { ModuleSpec } from '@ketvietlab/ketjs'

/**
 * What one group of screens (customers, tags, quotations…) adds to the Sales module: its
 * routes, islands, menus, joints, fills, functions and messages. `index.ts` only composes
 * these; a group never reaches into another group's declarations.
 */
export type SaleGroup = Pick<ModuleSpec, 'functions' | 'islands' | 'joints' | 'menus' | 'routes'> & {
  /** Template fragments by fill key; groups that share a key are joined in composition order. */
  fills?: Record<string, string>
  messages?: { vi: Record<string, string>; en: Record<string, string> }
}

const merge = <T>(what: string, parts: ReadonlyArray<Record<string, T> | undefined>): Record<string, T> => {
  const out: Record<string, T> = {}
  for (const part of parts)
    for (const [key, value] of Object.entries(part ?? {})) {
      if (key in out) throw new Error(`sale_backend: two groups declare ${what} "${key}"`)
      out[key] = value
    }
  return out
}

/** The module's declarations, in the order the groups are given. */
export const composeGroups = (groups: readonly SaleGroup[]) => {
  const fills: Record<string, string> = {}
  for (const group of groups)
    for (const [key, fragment] of Object.entries(group.fills ?? {}))
      fills[key] = (fills[key] ?? '') + fragment
  return {
    functions: merge(
      'function',
      groups.map((group) => group.functions),
    ),
    islands: merge(
      'island',
      groups.map((group) => group.islands),
    ),
    joints: merge(
      'joint',
      groups.map((group) => group.joints),
    ),
    menus: merge(
      'menu',
      groups.map((group) => group.menus),
    ),
    routes: merge(
      'route',
      groups.map((group) => group.routes),
    ),
    fills,
    messages: {
      vi: merge(
        'message',
        groups.map((group) => group.messages?.vi),
      ),
      en: merge(
        'message',
        groups.map((group) => group.messages?.en),
      ),
    },
  }
}
