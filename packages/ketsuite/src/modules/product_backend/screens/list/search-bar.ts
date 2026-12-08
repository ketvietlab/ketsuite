import { searchFilterRuleLabel } from 'faifo-design'
import type { SearchFacet, SearchFilterConfig, SearchFilterOperator, SearchGroupByOption } from 'faifo-design'
import type { ListState } from '@ketvietlab/ketjs'
import type { ProductListFavorite } from './types.ts'

const flatten = (options: readonly SearchGroupByOption[]): SearchGroupByOption[] =>
  options.flatMap((option) => (option.options?.length ? flatten(option.options) : [option]))

/** The bar for an applied query: its facets, rules and saved searches, on the frame's static options. */
export const productSearchConfig = (
  base: SearchFilterConfig,
  state: ListState,
  favorites: readonly ProductListFavorite[],
  href: string,
): SearchFilterConfig => {
  const filterLabel = new Map(base.filters.map((option) => [option.id, option.label]))
  const groupLabel = new Map(flatten(base.groupBy).map((option) => [option.id, option.label]))
  const fields = new Map(base.customFilterFields.map((field) => [field.value, field]))
  const customFilters = state.filters.flatMap((filter, index) => {
    if (filter.kind !== 'rule') return []
    const field = fields.get(filter.field)
    return [
      {
        id: `rule:${index}`,
        field: filter.field,
        operator: filter.operator as SearchFilterOperator,
        value: Array.isArray(filter.value) ? filter.value.join(',') : String(filter.value ?? ''),
        label: searchFilterRuleLabel({
          fieldLabel: field?.label ?? filter.field,
          operator: filter.operator as SearchFilterOperator,
          value: filter.value,
          choices: field?.choices,
          operatorLabels: base.labels.operatorLabels,
        }),
      },
    ]
  })
  const groupId = (group: ListState['groupBy'][number]) =>
    `${group.key}${group.interval ? `:${group.interval}` : ''}`
  const facets: SearchFacet[] = [
    ...state.presets.map((key) => ({
      id: `preset:${key}`,
      type: 'filter' as const,
      label: filterLabel.get(`preset:${key}`) ?? key,
    })),
    ...(state.includeArchived
      ? [{ id: 'archived', type: 'filter' as const, label: filterLabel.get('archived') ?? 'archived' }]
      : []),
    ...customFilters.map(({ id, label }) => ({ id, type: 'filter' as const, label })),
    ...state.groupBy.map((group) => ({
      id: groupId(group),
      type: 'groupBy' as const,
      label: groupLabel.get(groupId(group)) ?? group.key,
    })),
    ...(state.favoriteId
      ? [
          {
            id: state.favoriteId,
            type: 'favorite' as const,
            label: favorites.find((favorite) => favorite.id === state.favoriteId)?.name ?? state.favoriteId,
          },
        ]
      : []),
  ]
  const active = (id: string) =>
    id === 'archived' ? state.includeArchived : state.presets.includes(id.replace(/^preset:/, ''))
  const grouped = new Set(state.groupBy.map(groupId))
  const mark = (options: readonly SearchGroupByOption[]): SearchGroupByOption[] =>
    options.map((option) =>
      option.options?.length
        ? { ...option, options: mark(option.options) }
        : { ...option, active: grouped.has(option.id) },
    )
  return {
    ...base,
    capabilities: { ...base.capabilities, favorites: false },
    // Typed text stays in the field (`applyOnInput`); it is never a chip.
    query: state.q ?? '',
    facets,
    filters: base.filters.map((option) => ({ ...option, active: active(option.id) })),
    groupBy: mark(base.groupBy),
    favorites: favorites.map((favorite) => ({
      id: favorite.id,
      label: favorite.name,
      isDefault: favorite.isDefault,
      active: state.favoriteId === favorite.id,
    })),
    customFilters,
    ...(base.manager
      ? { manager: { ...base.manager, applyInput: { ...base.manager.applyInput, returnTo: href } } }
      : {}),
  }
}

/** What the bar holds apart from its typed text, in the shape it sends. */
export const structureOf = (input: {
  filters: readonly string[]
  groupBy: readonly string[]
  customFilters: ReadonlyArray<{ field: string; operator: string; value: string }>
  favoriteId: string | null
}): string =>
  JSON.stringify([
    [...input.filters].sort(),
    input.groupBy,
    input.customFilters.map((rule) => [rule.field, rule.operator, rule.value]),
    input.favoriteId,
  ])

export const configStructure = (config: SearchFilterConfig): string => {
  const rules = new Set((config.customFilters ?? []).map((rule) => rule.id))
  return structureOf({
    filters: config.facets
      .filter((facet) => facet.type === 'filter' && !rules.has(facet.id))
      .map((facet) => facet.id),
    groupBy: config.facets.filter((facet) => facet.type === 'groupBy').map((facet) => facet.id),
    customFilters: config.customFilters ?? [],
    favoriteId: config.facets.find((facet) => facet.type === 'favorite')?.id ?? null,
  })
}
