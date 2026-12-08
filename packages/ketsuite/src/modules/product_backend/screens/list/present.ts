import { formatMoney } from '../../../../ui/money-format.ts'
import { formatNumber } from '../../../../ui/number-format.ts'
import { format } from './format.ts'
import type { ProductListGroup, ProductListProps, ProductListRow } from './types.ts'

const truthy = (value: unknown): boolean => value === true || value === 1 || value === '1' || value === 'true'

/** The list's words and numbers: what a row's figures and a group's name read as, in the page's language. */
export const createWording = (props: ProductListProps) => {
  const labels = props.labels
  const lang: 'vi' | 'en' = props.lang === 'en' ? 'en' : 'vi'
  const money = (value: number) => formatMoney({ locale: lang }, value)
  const typeLabel = (type: string) =>
    type === 'service'
      ? labels.typeService
      : type === 'goods'
        ? labels.typeGoods
        : type === 'combo'
          ? (labels.typeCombo ?? 'Combo')
          : type
  return {
    labels,
    lang,
    // Variants priced apart show where the product starts; one price shows as it is.
    price: (row: ProductListRow): string => {
      const amount = money(Number(row.fromPrice ?? row.listPrice))
      return row.priceVaries ? format(labels.priceFrom, { price: amount }) : amount
    },
    quantity: (value: number) => formatNumber(lang, value, 3),
    percent: (value: number) => formatNumber(lang, value, 1),
    typeLabel,
    groupName(group: ProductListGroup): string {
      return group.value == null
        ? labels['group.none']
        : group.field === 'type'
          ? typeLabel(String(group.value))
          : group.name
            ? group.name
            : ['active', 'saleOk', 'purchaseOk'].includes(group.field)
              ? truthy(group.value)
                ? labels['group.yes']
                : labels['group.no']
              : String(group.value)
    },
  }
}
export type Wording = ReturnType<typeof createWording>
