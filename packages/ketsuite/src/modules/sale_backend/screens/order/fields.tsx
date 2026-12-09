// The order's form fields: the relation pickers (customer, warehouse, pricelist, payment
// term, salesperson, team, tags) and the delivery plan. A field is a pure function of the
// record context and its drafts.

import { recordIsland } from '../../../../ui/client/record-runtime.tsx'
import type { FieldProps, RelationSelectConfig } from 'faifo-design'
import { paymentTermPicker } from './payment-term-picker.ts'
import { field, options, t } from './shared.tsx'
import type { Context } from './shared.tsx'
import type { Row } from './types.ts'

const RELATION_LABELS = [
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
] as const

export const relationField = (
  c: Context,
  name: string,
  label: string,
  {
    labels: extra,
    ...config
  }: Partial<Omit<RelationSelectConfig, 'labels'>> & {
    labels?: Partial<RelationSelectConfig['labels']>
  },
  choose?: string,
  dialogTitle?: string,
): FieldProps => {
  const base = field(c, name, label, { required: config.required ?? true })
  const labels = Object.fromEntries(RELATION_LABELS.map((key) => [key, c.t(`backend.relation.${key}`)]))
  return {
    ...base,
    control: recordIsland('backend.relation-select', {
      id: base.id,
      config: {
        name,
        triggerId: base.id,
        ariaLabel: base.label,
        value: base.value || null,
        required: true,
        disabled: c.busy,
        invalid: Boolean(base.error),
        describedBy: base.error ? `${base.id}-error` : undefined,
        ...config,
        labels: {
          ...labels,
          dialogTitle: dialogTitle ?? base.label,
          ...(choose ? { choose } : {}),
          ...extra,
        },
      },
    }),
  }
}

/** The quotation's payment term: its options, and for whoever may, a typed name made a new term. */
export const paymentTermField = (c: Context): FieldProps => {
  const picker = paymentTermPicker((key) => c.t(key), c.data.lang, c.data.paymentTerms)
  const base = field(c, 'paymentTermId', 'paymentTerm')
  const describedBy = [picker.help ? `${base.id}-help` : '', base.error ? `${base.id}-error` : '']
    .filter(Boolean)
    .join(' ')
  return {
    ...relationField(c, 'paymentTermId', 'paymentTerm', {
      required: false,
      options: options(c, 'terms'),
      labels: picker.labels,
      describedBy: describedBy || undefined,
      ...(picker.manager ? { manager: picker.manager } : {}),
    }),
    ...(picker.help ? { help: picker.help } : {}),
  }
}

/**
 * Who sells it and with which team (D16). Creating, empty means the customer's salesperson or the
 * creator and their team; on a saved order the pickers hold its own.
 */
export const salesFields = (c: Context, creating: boolean): FieldProps[] =>
  (c.data.choices.salespeople ?? []).length || (c.data.choices.teams ?? []).length
    ? [
        relationField(c, 'userId', 'salesperson', {
          required: false,
          options: options(c, 'salespeople'),
          ...(creating ? {} : { value: String(c.data.record.userId ?? '') || null }),
        }),
        {
          ...relationField(c, 'teamId', 'team', {
            required: false,
            options: options(c, 'teams'),
            ...(creating ? {} : { value: String(c.data.record.teamId ?? '') || null }),
          }),
          ...(creating ? { help: t(c, 'sales.createHelp') } : {}),
        },
      ]
    : []

/** TT99 C22: the invoice in the organisation's name or a person's; the customer's mark is the default. */
export const invoiceToField = (c: Context, value: string): FieldProps =>
  field(c, 'invoiceToOrganisation', 'invoiceTo', {
    type: 'select',
    value,
    options: [
      { value: 'true', label: t(c, 'order.invoiceTo.organisation') },
      { value: 'false', label: t(c, 'order.invoiceTo.person') },
    ],
    help: t(c, 'buyer.help'),
  })

/**
 * The customer is found on the server and can be created on the spot, as on the list's
 * former create page; the company's own partners are not customers.
 */
export const customerField = (c: Context): FieldProps =>
  relationField(
    c,
    'partnerId',
    'customer',
    {
      options: (c.data.choices.partners ?? []).map((row) => ({
        value: String(row.id),
        label: row.ref ? `${String(row.ref)} · ${String(row.name)}` : String(row.name),
      })),
      manager: {
        listFunction: 'partner.listPartners',
        // A partner that only supplies the company is not offered as a customer (P48).
        listInput: { includeArchived: false, customers: true },
        // A contact book outgrows any preload: typing searches the server.
        searchInDropdown: true,
        excludeIds: (c.data.choices.ownPartners ?? []).map((row) => String(row.id)),
        saveFunction: 'partner.createPartnerInRole',
        saveDefaults: { kind: 'company', role: 'customer' },
        fields: [
          { name: 'name', label: c.t('partner_backend.field.name'), required: true },
          {
            name: 'kind',
            label: c.t('partner_backend.field.kind'),
            type: 'select',
            required: true,
            options: ['company', 'person'].map((value) => ({ value, label: c.t(`partner.kind.${value}`) })),
          },
          { name: 'ref', label: c.t('partner_backend.field.ref') },
          { name: 'email', label: c.t('partner_backend.field.email'), type: 'email' },
          { name: 'phone', label: c.t('partner_backend.field.phone'), type: 'tel' },
        ],
      },
    },
    undefined,
    t(c, 'relation.customers'),
  )

/** A tenant without a warehouse cannot quote yet: say where to create one instead of a dead end. */
export const warehouseField = (c: Context): FieldProps => {
  const warehouses = options(c, 'warehouses')
  // K15: the only warehouse comes chosen; what the seller picks stays picked.
  const chosen = c.draft('warehouseId', String(c.data.record.warehouseId ?? ''))
  const base = relationField(c, 'warehouseId', 'warehouse', {
    options: warehouses,
    disabled: c.busy || warehouses.length === 0,
    value: chosen || null,
  })
  return warehouses.length ? base : { ...base, help: t(c, 'setup.warehouse') }
}

export const deliveryFields = (c: Context): FieldProps[] => [
  field(c, 'shippingPolicy', 'shippingPolicy', {
    layout: 'inline',
    type: 'select',
    value: String(c.data.record.shippingPolicy ?? 'direct'),
    options: ['direct', 'one'].map((value) => ({ value, label: t(c, `shippingPolicy.${value}`) })),
  }),
  field(c, 'commitmentDate', 'commitmentDate', {
    layout: 'inline',
    type: 'date',
    value: String(c.data.record.commitmentDay ?? c.data.record.commitmentDate ?? '').slice(0, 10),
    help: `${t(c, 'field.expectedDate')}: ${String((c.data.record.display as Row | undefined)?.expectedDate ?? c.data.record.expectedDate ?? '—')}`,
  }),
]
