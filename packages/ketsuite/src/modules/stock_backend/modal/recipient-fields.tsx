import type { FieldProps } from 'faifo-design'
import { recordIsland } from '../../../ui/client/record-runtime.tsx'

/** A parcel's recipient, as `stock.saveShipment` and `stock.createShipment` take it. */
export const RECIPIENT_KEYS = [
  'recipientName',
  'recipientPhone',
  'recipientProvince',
  'recipientCommune',
  'recipientStreet',
] as const
export type RecipientKey = (typeof RECIPIENT_KEYS)[number]

const LENGTHS: Partial<Record<RecipientKey, number>> = {
  recipientName: 120,
  recipientPhone: 24,
  recipientStreet: 200,
}

/**
 * One recipient field: text up to its length, or the province and commune pickers, which search the address
 * divisions (`stock.listRecipientDivisions`); the commune's list follows the province typed beside it.
 * `chosen` names the division the field holds, which the picker shows before it searches.
 */
export function recipientField(
  c: { t: (key: string) => string; busy: boolean },
  base: FieldProps,
  name: RecipientKey,
  chosen: string | null,
): FieldProps {
  if (name !== 'recipientProvince' && name !== 'recipientCommune')
    return { ...base, maxLength: LENGTHS[name] }
  const value = String(base.value ?? '')
  return {
    ...base,
    control: recordIsland('backend.relation-select', {
      id: base.id,
      config: {
        name,
        triggerId: base.id,
        ariaLabel: base.label,
        value: value || null,
        options: value ? [{ value, label: chosen ?? value }] : [],
        required: true,
        disabled: c.busy,
        invalid: Boolean(base.error),
        describedBy: base.error ? `${base.id}-error` : undefined,
        manager: {
          listFunction: 'stock.listRecipientDivisions',
          valueField: 'id',
          labelField: 'name',
          searchInDropdown: true,
          ...(name === 'recipientCommune' ? { listInputFields: { province: 'recipientProvince' } } : {}),
        },
        labels: Object.fromEntries(
          ['choose', 'search', 'noRecords', 'close', 'select', 'clear', 'chosen'].map((key) => [
            key,
            c.t(`backend.relation.${key}`),
          ]),
        ),
      },
    }),
  }
}
