// The customer page's form fields: plain fields over the draft, and the design system's relation
// picker over a short list the context loaded (no plain select).

import type { FieldProps, RelationSelectConfig } from 'faifo-design'
import { recordIsland } from '../../../../ui/client/record-runtime.tsx'
import type { paymentTermPicker } from '../order/payment-term-picker.ts'
import { CUSTOMER_KINDS } from './form.ts'
import { customerText as t } from './page-text.ts'
import type { CustomerContext as Context } from './page-text.ts'
import type { CustomerPageData } from './types.ts'

export const field = (c: Context, name: string, props: Partial<FieldProps> = {}): FieldProps => ({
  id: 'sale-customer-' + name,
  name,
  label: t(c, name),
  value: c.draft(name, String(c.data.record[name] ?? '')),
  error: c.fieldError(name),
  disabled: c.busy || !c.data.save,
  ...props,
})

/** A relation picker of the design system over a short list the context loaded (no plain select). */
export const relation = (
  c: Context,
  name: string,
  label: string,
  key: keyof CustomerPageData['choices'],
  editable: boolean,
  picker?: ReturnType<typeof paymentTermPicker>,
): FieldProps => {
  const base = field(c, name, {
    label: t(c, label),
    disabled: c.busy || !editable,
    ...(picker?.help && editable ? { help: picker.help } : {}),
  })
  const labels = Object.fromEntries(
    [
      'choose',
      'search',
      'more',
      'noRecords',
      'loading',
      'loadError',
      'close',
      'select',
      'create',
      'edit',
      'save',
      'cancel',
      'remove',
      'confirmRemove',
      'retry',
      'clear',
      'chosen',
    ].map((word) => [word, c.t(`backend.relation.${word}`)]),
  ) as Omit<RelationSelectConfig['labels'], 'dialogTitle'>
  const config: RelationSelectConfig = {
    name,
    triggerId: base.id,
    ariaLabel: String(base.label),
    value: String(base.value ?? '') || null,
    options: c.data.choices[key].map((row) => ({ value: String(row.id), label: String(row.name) })),
    invalid: Boolean(base.error),
    describedBy:
      [base.help ? `${base.id}-help` : '', base.error ? `${base.id}-error` : ''].filter(Boolean).join(' ') ||
      undefined,
    labels: { ...labels, dialogTitle: String(base.label), ...picker?.labels },
    disabled: Boolean(base.disabled),
    ...(picker?.manager ? { manager: picker.manager } : {}),
  }
  return { ...base, control: recordIsland('backend.relation-select', { id: base.id!, config }) }
}

export const buyerTaxKindOf = (c: Context): string =>
  c.data.record.buyerTaxKind === 'organisation' ? 'organisation' : 'standard'

export const contactFields = (c: Context): FieldProps[] => [
  field(c, 'name', { required: true, maxLength: 200 }),
  field(c, 'kind', {
    type: 'select',
    value: c.draft('kind', String(c.data.record.kind ?? 'person')),
    options: CUSTOMER_KINDS.map((value) => ({ value, label: t(c, 'kind.' + value) })),
  }),
  field(c, 'ref', { maxLength: 64 }),
  field(c, 'vat', { maxLength: 64 }),
  field(c, 'phone', { type: 'tel', inputMode: 'tel', maxLength: 64 }),
  field(c, 'email', { type: 'email', inputMode: 'email', maxLength: 200 }),
  relation(c, 'salespersonId', 'salesperson', 'salespeople', c.data.save),
  relation(c, 'pricelistId', 'pricelist', 'pricelists', c.data.save),
]
