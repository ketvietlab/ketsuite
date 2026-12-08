import type {
  FieldOption,
  FieldProps,
  RelationManager,
  RelationOption,
  RelationSelectConfig,
} from 'faifo-design'
import { recordStateSelectControl } from '../../../../ui/client/record-form.tsx'
import { recordIsland } from '../../../../ui/client/record-runtime.tsx'
import { relationLabels } from '../../../backend/relation-select.ts'
import { shelfLifeFields } from '../../../stock/lot-policy.ts'
import { inventoryTrackingValue } from './inventory-tracking.ts'
import { GENERAL_FIELDS, TRACKING, can, money, num, plain, present, t } from './shared.ts'
import type { Context, TemplateRecord } from './types.ts'

export const fieldId = (name: string): string => `product-record-${name}`

type Spec = Omit<FieldProps, 'id' | 'name' | 'label' | 'value'> & {
  value: unknown
  /** Shown disabled with its reason; the command leaves the value alone. */
  locked?: string | null
  /** How the value reads in the read-only view. */
  fact?: (value: unknown) => string
}

/** A field of the record form: typed input survives a refusal, the refusal shows on it. */
const field = (c: Context, name: string, spec: Spec): FieldProps => {
  const { value, locked, fact: _fact, ...props } = spec
  // Locked general fields share one reason, said once above the form.
  const general = GENERAL_FIELDS.has(name) && !can(c, 'save')
  const base: FieldProps = {
    ...props,
    id: fieldId(name),
    name,
    label: t(c, `field.${name}`),
    error:
      c.fieldError(name) ??
      (name === 'inventoryTracking' ? (c.fieldError('tracking') ?? c.fieldError('isStorable')) : null),
    disabled: c.busy || general || Boolean(locked) || props.disabled === true,
    help: (general ? null : locked) ?? props.help ?? null,
  }
  if (props.type === 'checkbox')
    return { ...base, submitValue: '1', checked: c.draftChecked(name, '1', value === true) }
  return { ...base, value: c.draft(name, String(value ?? '')) }
}

/** A relational field, as the search-and-create picker the catalogue uses. */
const relationField = (
  c: Context,
  name: 'categoryId' | 'brandId',
  options: FieldOption[],
  manager: RelationManager,
  dialogTitle: string,
  none = t(c, 'none'),
): FieldProps => {
  const base = field(c, name, { type: 'select', value: c.data.record[name] ?? '' })
  const config: RelationSelectConfig = {
    name,
    ariaLabel: base.label,
    value: (base.value as string) || null,
    disabled: base.disabled === true,
    options: [{ value: '', label: none }, ...options],
    labels: relationLabels(c.t, dialogTitle),
    manager,
  }
  return { ...base, control: recordIsland('backend.relation-select', { id: base.id, config }) }
}

/**
 * The product's tags, typed into the field: what is typed matches the tenant's tags and,
 * for whoever may create one, a missing name becomes a new tag in a small dialog that
 * chooses it at once (a tenant with no tag yet can tag its first product). The record
 * runtime reads the page again when the tag exists, keeping what is being edited; the
 * product's save attaches it. `product.createTag` keeps the tag rules and checks the
 * caller again, so whoever may not create sees no create command.
 */
const tagField = (c: Context): FieldProps => {
  const base = field(c, 'tagIds', {
    value: (c.data.record.tagIds ?? []).join(','),
    layout: 'inline',
    help: t(c, 'tagsHelp'),
  })
  const creates = can(c, 'createTag') && !base.disabled
  const config: RelationSelectConfig = {
    name: 'tagIds',
    ariaLabel: base.label,
    triggerId: base.id,
    invalid: Boolean(base.error),
    describedBy:
      [base.help ? `${base.id}-help` : '', base.error ? `${base.id}-error` : ''].filter(Boolean).join(' ') ||
      null,
    multiple: true,
    presentation: 'tags',
    values: String(base.value ?? '')
      .split(',')
      .filter(Boolean),
    disabled: base.disabled === true,
    options: c.data.tags ?? [],
    labels: {
      ...relationLabels(c.t, t(c, 'field.tagIds')),
      choose: t(c, 'chooseTags'),
      createTitle: t(c, 'tagCreateTitle'),
      createNamed: t(c, 'p27.createNamed'),
    },
    ...(creates
      ? {
          manager: {
            listFunction: 'product.listTags',
            saveFunction: 'product.createTag',
            saveDefaults: { lang: c.data.lang },
            fields: [{ name: 'name', label: t(c, 'tagName'), required: true }],
          },
        }
      : {}),
  }
  return {
    ...base,
    help: creates ? t(c, 'tagsCreateHelp') : base.help,
    control: recordIsland('backend.relation-select', { id: base.id, config }),
  }
}

/**
 * The product's unit, as a picker that searches the tenant's units and, for whoever may
 * create one, offers the typed name as a new unit in a small dialog that chooses it at
 * once: a tenant with no unit yet can still make its first product. `uom.createUnit` makes
 * a reference unit (factor 1, no parent), checks the caller again and refuses an id that
 * exists, so the picker sets `editable: false` and its "more" list offers no Edit command:
 * renames and conversions stay on the units screen, with its rules for a unit in use. Boxes and cartons that count a unit are set up there as before. The record runtime reads the page again
 * when the unit exists, keeping what is being edited.
 */
const uomField = (c: Context): FieldProps => {
  const spec = specs(c).uomId!
  const base = field(c, 'uomId', spec)
  const creates = can(c, 'createUom') && !base.disabled
  const manager: RelationManager | undefined = can(c, 'listUoms')
    ? {
        listFunction: 'uom.listUnits',
        ...(creates
          ? {
              saveFunction: 'uom.createUnit',
              editable: false,
              saveDefaults: { lang: c.data.lang },
              fields: [{ name: 'name', label: t(c, 'uomName'), required: true }],
            }
          : {}),
      }
    : undefined
  const config: RelationSelectConfig = {
    name: 'uomId',
    ariaLabel: base.label,
    triggerId: base.id,
    invalid: Boolean(base.error),
    describedBy:
      [base.help ? `${base.id}-help` : '', base.error ? `${base.id}-error` : ''].filter(Boolean).join(' ') ||
      null,
    value: (base.value as string) || null,
    required: true,
    disabled: base.disabled === true,
    options: [...c.data.uoms],
    labels: {
      ...relationLabels(c.t, c.t('product_backend.relation.units')),
      createTitle: t(c, 'uomCreateTitle'),
      createNamed: t(c, 'p27.createNamed'),
    },
    ...(manager ? { manager } : {}),
  }
  return {
    ...base,
    help: creates && !isCombo(c) ? t(c, 'uomCreateHelp') : base.help,
    control: recordIsland('backend.relation-select', { id: base.id, config }),
  }
}

export const isCombo = (c: Context) => c.draft('type', c.data.record.type) === 'combo'
const typeOptions = (c: Context): FieldOption[] =>
  c.data.types.map((type) => ({ value: type, label: t(c, type) }))
const trackingOptions = (c: Context): FieldOption[] =>
  TRACKING.map((value) => ({ value, label: t(c, `tracking${value[0]!.toUpperCase()}${value.slice(1)}`) }))
const combinedTrackingValue = (c: Context): string =>
  c.creating && (!c.data.duplicateSourceId || c.data.record.tracking === 'serial')
    ? 'quantity'
    : inventoryTrackingValue(c.data.record)
const combinedTrackingOptions = (c: Context): FieldOption[] =>
  ['none', 'quantity', 'lot', ...(!c.creating && c.data.record.tracking === 'serial' ? ['serial'] : [])].map(
    (value) => ({ value, label: t(c, `inventoryTracking${value[0]!.toUpperCase()}${value.slice(1)}`) }),
  )
export const optionLabel = (options: FieldOption[], value: unknown): string =>
  options.find((option) => option.value === String(value ?? ''))?.label ?? '—'

/** A unit read back names what it counts, as its choice does (Hộp 6 · 6 Chai). */
const unitFact = (options: RelationOption[], value: unknown): string => {
  const option = options.find((entry) => entry.value === String(value ?? ''))
  return option ? [option.label, option.description].filter(Boolean).join(' · ') : '—'
}

// Money and measures are the design system's localized number fields, as MoneyField and
// NumberField draw them: the stored plain decimal, grouped in the reader's language.
const amount = (c: Context, value: unknown): Spec => ({
  value: plain(value),
  type: 'decimal',
  inputMode: 'decimal',
  numberLocale: c.data.lang,
  align: 'end',
  suffix: '₫',
  maxLength: 16,
  fact: (saved) => money(c, saved),
})
const measure = (c: Context, value: unknown, suffix: string): Spec => ({
  value: plain(value),
  type: 'decimal',
  inputMode: 'decimal',
  numberLocale: c.data.lang,
  align: 'end',
  suffix,
  maxLength: 12,
  fact: (saved) => (present(saved) ? `${num(c, saved, 3)} ${suffix}` : '—'),
})

/** Every field of the record form, by name, from what was saved. */
const taxField = (c: Context, organisation: boolean, held: string, options: FieldOption[]): Spec => ({
  value: held,
  type: 'select',
  options: [{ value: '', label: t(c, organisation ? 'taxSameAsSale' : 'taxNone') }, ...options],
  locked: can(c, 'setTax') ? null : t(c, 'denied'),
  help: t(c, organisation ? 'organisationTaxHelp' : 'saleTaxHelp'),
  fact: () => (held ? optionLabel(options, held) : t(c, organisation ? 'taxSameAsSale' : 'taxNone')),
})

const specs = (c: Context): Record<string, Spec> => {
  const record = c.data.record
  const stockLocked = record.stockLocked ? t(c, 'stockLocked') : null
  const stockSetupLocked = can(c, 'configureStock') ? stockLocked : t(c, 'stockSetup')
  const legacySerial = !c.creating && record.tracking === 'serial'
  const account = (income: boolean): Spec => {
    const data = c.data.accounts
    const resolved = income ? data?.income : data?.purchase
    const options = (income ? data?.incomeOptions : data?.purchaseOptions) ?? []
    return {
      value: income ? data?.incomeAccountId : data?.expenseAccountId,
      type: 'select',
      options: [{ value: '', label: t(c, 'accountInherit') }, ...options],
      locked: can(c, 'setAccounts') ? null : t(c, 'denied'),
      help:
        !c.creating && resolved?.label
          ? t(c, 'accountResolved', { label: resolved.label })
          : t(c, 'accountInheritHelp'),
      fact: (saved) => (saved ? optionLabel(options, saved) : (resolved?.label ?? t(c, 'accountInherit'))),
    }
  }
  const taxOptions = c.data.tax?.options ?? []
  const taxSpec = (organisation: boolean): Spec => {
    // The mapping is Accounting's (`data.tax`), not a field of the product record: the fact reads it.
    const held = (organisation ? c.data.tax?.organisationTaxId : c.data.tax?.taxId) ?? ''
    return taxField(c, organisation, held, taxOptions)
  }
  return {
    taxId: taxSpec(false),
    organisationTaxId: taxSpec(true),
    incomeAccountId: account(true),
    expenseAccountId: account(false),
    name: { value: record.name, required: true, maxLength: 200, span: 'full' },
    defaultCode: { value: record.defaultCode, maxLength: 20, required: c.creating },
    barcode: {
      value: record.barcode,
      inputMode: 'numeric',
      maxLength: 14,
      help: t(c, 'barcodeHelp'),
      locked: can(c, 'setBarcode') ? null : t(c, 'barcodeSetup'),
    },
    type: {
      value: record.type,
      type: 'select',
      options: typeOptions(c),
      required: true,
      // The kind of product is fixed once it exists: stock and accounting read it.
      disabled: !c.creating,
      fact: (saved) => optionLabel(typeOptions(c), saved),
    },
    saleOk: { value: record.saleOk, type: 'checkbox', fact: (saved) => (saved ? '✓' : '—') },
    saleVariantMode: {
      value: isCombo(c) ? 'inline' : (record.saleVariantMode ?? 'inline'),
      type: 'select',
      options: [
        { value: 'inline', label: t(c, 'variantInline') },
        { value: 'matrix', label: t(c, 'variantMatrix') },
      ],
      disabled: isCombo(c),
      help: t(c, 'variantModeHelp'),
      fact: (saved) => t(c, saved === 'matrix' ? 'variantMatrix' : 'variantInline'),
    },
    purchaseOk: { value: record.purchaseOk, type: 'checkbox', fact: (saved) => (saved ? '✓' : '—') },
    description: { value: record.description, type: 'textarea', rows: 3, maxLength: 2000, span: 'full' },
    listPrice: { ...amount(c, record.listPrice), required: true },
    compareAtPrice: { ...amount(c, record.compareAtPrice), help: t(c, 'compareAtHelp') },
    costPrice: {
      ...amount(c, record.costPrice),
      help: t(c, 'costHelp'),
      locked: can(c, 'setCost') ? stockLocked : t(c, 'denied'),
    },
    saleWarning: {
      value: record.saleWarning ?? '',
      type: 'textarea',
      rows: 3,
      maxLength: 300,
      span: 'full',
      help: t(c, 'saleWarningHelp'),
      locked: can(c, 'save') ? null : t(c, 'generalSetup'),
    },
    saleDelay: {
      value: record.saleDelay == null ? '' : String(record.saleDelay),
      type: 'number',
      min: 0,
      max: 365,
      inputMode: 'numeric',
      help: t(c, 'saleDelayHelp'),
    },
    inventoryTracking: {
      value: combinedTrackingValue(c),
      type: 'select',
      options: combinedTrackingOptions(c),
      help: t(c, 'inventoryTrackingHelp'),
      locked: stockSetupLocked ?? (legacySerial ? t(c, 'serialTrackingLegacy') : null),
      fact: () => optionLabel(combinedTrackingOptions(c), combinedTrackingValue(c)),
    },
    isStorable: {
      value: record.isStorable,
      type: 'checkbox',
      locked: stockSetupLocked,
      fact: (saved) => (saved ? '✓' : '—'),
    },
    tracking: {
      value: record.tracking,
      type: 'select',
      options: trackingOptions(c),
      locked: stockSetupLocked,
      fact: (saved) => optionLabel(trackingOptions(c), saved),
    },
    ...Object.fromEntries(
      shelfLifeFields.map((field) => [
        field,
        {
          value: record[field] == null ? '' : String(record[field]),
          inputMode: 'numeric',
          help: field === 'shelfLifeMonths' ? t(c, 'shelfLifeHelp') : null,
          locked: can(c, 'configureStock') ? null : t(c, 'stockSetup'),
        },
      ]),
    ),
    uomId: {
      value: record.uomId ?? '',
      type: 'select',
      options: c.data.uoms,
      required: true,
      help: t(c, isCombo(c) ? 'comboUnitHelp' : 'uomHelp'),
      locked: c.data.uomLocked ? t(c, 'uomLocked') : null,
      fact: (saved) => unitFact(c.data.uoms, saved),
    },
    weight: measure(c, record.weight, 'kg'),
    volume: measure(c, record.volume, 'm³'),
    hsCode: {
      value: record.hsCode,
      inputMode: 'numeric',
      maxLength: 12,
      help: t(c, 'hsHelp'),
      // With the barcode in the stock setup, as on a variant.
      locked: can(c, 'setBarcode') ? null : t(c, 'hsSetup'),
    },
    origin: { value: record.origin, maxLength: 80 },
  }
}

export const formField = (c: Context, name: string): FieldProps => {
  if (name === 'type' && c.creating) {
    const base = field(c, name, specs(c)[name]!)
    return {
      ...base,
      control: recordStateSelectControl({
        id: base.id,
        name,
        state: 'type',
        value: String(base.value ?? ''),
        options: typeOptions(c),
        required: true,
        disabled: base.disabled === true,
      }),
    }
  }
  if (name === 'tagIds') return tagField(c)
  if (name === 'comboIds') {
    const base = field(c, name, {
      value: (c.data.record.comboIds ?? []).join(','),
      layout: 'inline',
      help: t(c, 'combosHelp'),
      required: true,
    })
    const config: RelationSelectConfig = {
      name,
      ariaLabel: base.label,
      multiple: true,
      required: true,
      values: String(base.value ?? '')
        .split(',')
        .filter(Boolean),
      disabled: base.disabled === true,
      options: c.data.combos ?? [],
      labels: {
        ...relationLabels(c.t, t(c, `field.${name}`)),
        choose: t(c, 'chooseCombos'),
      },
    }
    return { ...base, control: recordIsland('backend.relation-select', { id: base.id, config }) }
  }
  if (name === 'incomeAccountId' || name === 'expenseAccountId') {
    const spec = specs(c)[name]!
    const base = field(c, name, spec)
    const config: RelationSelectConfig = {
      name,
      ariaLabel: base.label,
      value: (base.value as string) || null,
      disabled: base.disabled === true,
      options: [...(spec.options ?? [])],
      labels: relationLabels(c.t, String(base.label)),
    }
    return { ...base, control: recordIsland('backend.relation-select', { id: base.id, config }) }
  }
  if (name === 'uomId') return uomField(c)
  if (name === 'categoryId')
    return relationField(
      c,
      'categoryId',
      c.data.categories,
      {
        listFunction: 'product.listCategories',
        descriptionField: 'path',
        saveFunction: 'product.saveCategory',
        fields: [{ name: 'name', label: t(c, 'field.categoryId'), required: true }],
      },
      c.t('product_backend.relation.categories'),
      // The mock's words for a product in no category (P45).
      t(c, 'noCategory'),
    )
  if (name === 'brandId')
    return relationField(
      c,
      'brandId',
      c.data.brands,
      {
        listFunction: 'product.listBrands',
        saveFunction: 'product.saveBrand',
        fields: [{ name: 'name', label: t(c, 'field.brandId'), required: true }],
      },
      c.t('product_backend.relation.brands'),
    )
  return field(c, name, specs(c)[name]!)
}

export const factOf = (c: Context, name: string): string => {
  if (name === 'comboIds')
    return (c.data.record.comboIds ?? []).map((id) => optionLabel(c.data.combos ?? [], id)).join(', ') || '—'
  if (name === 'tagIds')
    return (c.data.record.tagIds ?? []).map((id) => optionLabel(c.data.tags ?? [], id)).join(', ') || '—'
  if (name === 'categoryId')
    return c.data.record.categoryId
      ? optionLabel(c.data.categories, c.data.record.categoryId)
      : t(c, 'noCategory')
  if (name === 'brandId') return optionLabel(c.data.brands, c.data.record.brandId)
  const spec = specs(c)[name]!
  const saved = c.data.record[name as keyof TemplateRecord]
  if (spec.fact) return spec.fact(saved)
  return present(saved) ? String(saved) : '—'
}
