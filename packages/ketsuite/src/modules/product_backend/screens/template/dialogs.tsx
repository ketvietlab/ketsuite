import type { JSXChild } from '@ketvietlab/ketjs-view'
import { ActionGroup, Button, Field, FormGrid, Notice, Stack, Text } from 'faifo-design'
import { RecordCloseTrigger, RecordFieldForm } from '../../../../ui/client/record-form.tsx'
import { RECORD_COMMAND_FIELD, type RecordDialog } from '../../../../ui/client/record-runtime.tsx'

import { can, domId, plain, t } from './shared.ts'
import { levelProducts, warehouseOf } from './stock-levels.ts'
import type { Context, TemplateModalData } from './types.ts'

import { packagingOf } from './inventory-card.tsx'

// ── Dialogs ──────────────────────────────────────────────────────────────────

export const closeButton = (c: Context): JSXChild => (
  <RecordCloseTrigger children={<Button label={t(c, 'cancel')} variant="secondary" />} />
)
export const submitButton = (
  c: Context,
  form: string,
  command: string,
  label: string,
  disabled = false,
): JSXChild => (
  <Button
    label={label}
    type="submit"
    form={form}
    name={RECORD_COMMAND_FIELD}
    value={command}
    variant="primary"
    loading={c.busy}
    disabled={disabled}
  />
)

export const levelsDialog = (c: Context): JSXChild => {
  const warehouse = warehouseOf(c)
  if (!warehouse) return <Notice title={t(c, 'noStock')} message={t(c, 'variantGoneHelp')} tone="warning" />
  const rules = new Map(warehouse.orderpoints.map((rule) => [rule.productId, rule]))
  const products = levelProducts(c)
  const input = (product: { id: string; label: string }, key: 'min' | 'max'): JSXChild => {
    const name = `${key}.${product.id}`
    const rule = rules.get(product.id)
    return (
      <Field
        id={`product-levels-${key}-${domId(product.id)}`}
        name={name}
        label={c.data.hasVariants ? `${product.label} · ${t(c, `${key}Stock`)}` : t(c, `${key}Stock`)}
        type="decimal"
        inputMode="decimal"
        numberLocale={c.data.lang}
        align="end"
        suffix={c.data.uomName ?? undefined}
        maxLength={12}
        value={c.draft(name, rule ? plain(key === 'min' ? rule.minQuantity : rule.maxQuantity) : '')}
        error={c.fieldError(name)}
        disabled={c.busy}
      />
    )
  }
  return (
    <RecordFieldForm
      id="product-levels"
      kind={c.kind}
      command="levels"
      fields={[]}
      body={
        <Stack
          items={[
            <Text children={t(c, 'levelsHelp')} variant="bodyMd" />,
            <FormGrid
              columns={2}
              items={products.flatMap((product) => [input(product, 'min'), input(product, 'max')])}
            />,
          ]}
        />
      }
    />
  )
}

export const addPackagingDialog = (c: Context): JSXChild => {
  const choices = c.data.packagingChoices ?? []
  const unit = c.data.uomName ?? ''
  if (!choices.length) return <Text children={t(c, 'noPackagingChoice', { uom: unit })} variant="bodyMd" />
  return (
    <RecordFieldForm
      id="product-add-packaging"
      kind={c.kind}
      command="addPackaging"
      fields={[]}
      body={
        <Stack
          items={[
            <Field
              id="product-packaging-unit"
              name="uomId"
              label={t(c, 'packagingUnit')}
              type="select"
              required={true}
              options={[{ value: '', label: '—' }, ...choices]}
              value={c.draft('uomId', '')}
              help={t(c, 'addPackagingHelp', { uom: unit })}
              error={c.fieldError('uomId')}
              disabled={c.busy}
            />,
            !c.data.hasVariants && can(c, 'packagingBarcodes') ? (
              <Field
                id="product-packaging-barcode"
                name="barcode"
                label={t(c, 'packagingBarcode')}
                inputMode="numeric"
                maxLength={14}
                value={c.draft('barcode', '')}
                help={t(c, 'packagingBarcodeHelp')}
                error={c.fieldError('barcode')}
                disabled={c.busy}
              />
            ) : (
              ''
            ),
          ].filter(Boolean)}
        />
      }
    />
  )
}

export const packagingBarcodeDialog = (c: Context): JSXChild => {
  const packaging = packagingOf(c)
  if (!packaging)
    return <Notice title={t(c, 'variantGone')} message={t(c, 'variantGoneHelp')} tone="warning" />
  return (
    <RecordFieldForm
      id="product-packaging-barcode"
      kind={c.kind}
      command="packagingBarcode"
      fields={[]}
      body={
        <Field
          id="product-packaging-barcode"
          name="barcode"
          label={t(c, 'packagingBarcode')}
          inputMode="numeric"
          maxLength={14}
          value={c.draft('barcode', packaging.barcode ?? '')}
          help={t(c, 'packagingBarcodeHelp')}
          error={c.fieldError('barcode')}
          disabled={c.busy}
        />
      }
    />
  )
}

export const confirmDialog = (
  name: string,
  options: { permission: string; variant: 'primary' | 'destructive'; message: string },
): RecordDialog<TemplateModalData> => ({
  title: (c) => t(c, name),
  view: (c) => (
    <RecordFieldForm
      id={`product-${name}`}
      kind={c.kind}
      command={name}
      fields={
        name === 'archive'
          ? [
              {
                id: 'product-archive-reason',
                name: 'reason',
                label: t(c, 'archiveReason'),
                type: 'textarea',
                required: true,
                maxLength: 500,
                value: c.draft('reason', ''),
                error: c.fieldError('reason'),
                disabled: c.busy,
              },
            ]
          : []
      }
    />
  ),
  confirmation: {
    message: (c) => (can(c, options.permission) ? t(c, options.message) : t(c, 'denied')),
    label: (c) => t(c, name),
    cancelLabel: (c) => t(c, 'cancel'),
    form: () => `product-${name}`,
    command: name,
    variant: options.variant,
    disabled: (c) => c.busy || !can(c, options.permission),
  },
})

/** A dialog opened from its address by a role that cannot use it explains why and offers no command. */
export const guarded = (
  permission: (c: Context) => boolean,
  dialog: RecordDialog<TemplateModalData>,
): RecordDialog<TemplateModalData> => ({
  ...dialog,
  view: (c) =>
    permission(c) ? (
      dialog.view(c)
    ) : (
      <Notice title={dialog.title(c)} message={t(c, 'denied')} tone="warning" />
    ),
  actions: (c) => (permission(c) ? (dialog.actions?.(c) ?? '') : <ActionGroup actions={[closeButton(c)]} />),
})
