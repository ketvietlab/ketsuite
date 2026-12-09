import type { FilterOperator, FilterRule, ListSearchSpec, ServeContext } from '@ketvietlab/ketjs'

/** The rule the filter dialog posts (`applyFilter=1&filterField=…`), as the list state holds it. */
export const customRuleOf = (url: URL, spec: ListSearchSpec): FilterRule | null => {
  if (url.searchParams.get('applyFilter') !== '1') return null
  const field = spec.filterable?.find((candidate) => candidate.key === url.searchParams.get('filterField'))
  const operator = url.searchParams.get('filterOp') as FilterOperator | null
  if (!field || !operator) return null
  const raw = url.searchParams.get('filterValue') ?? ''
  const noValue = ['isTrue', 'isFalse', 'isSet', 'isNotSet'].includes(operator)
  const value = noValue
    ? undefined
    : operator === 'anyOf'
      ? raw
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean)
      : operator === 'between'
        ? raw.split(',').map((item) => (field.type === 'number' ? Number(item.trim()) : item.trim()))
        : field.type === 'number'
          ? Number(raw)
          : raw
  return { kind: 'rule', field: field.key, operator, ...(noValue ? {} : { value }) }
}

export const productFieldLabel = (
  _: ReturnType<ServeContext['translate']>,
  key: string,
  fallback: string,
): string => {
  const message = (
    {
      type: 'product_backend.field.type',
      categoryId: 'product_backend.field.category',
      tagId: 'product_backend.tag.title',
      uomId: 'product_backend.field.uom',
      active: 'product_backend.field.active',
      saleOk: 'product_backend.field.saleOk',
      purchaseOk: 'product_backend.field.purchaseOk',
      createdAt: 'product_backend.field.createdAt',
      updatedAt: 'product_backend.field.updatedAt',
      name: 'product_backend.field.name',
      description: 'product_backend.field.description',
      listPrice: 'product_backend.field.listPrice',
    } as Record<string, string>
  )[key]
  return message && _.resolves(message) ? _(message) : fallback
}
