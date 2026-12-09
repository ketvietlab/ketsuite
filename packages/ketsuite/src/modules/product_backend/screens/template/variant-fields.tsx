// A variant's own fields on its line of the product page (owner 03/12/2026, T-35): no dialog edits
// a variant any more. Its reference, barcode, HS code, measures, cost, packaging barcodes and
// whether it sells are typed on the line and saved by the page's one save (`product.saveRecord`,
// input `variants`), in its transaction. Each group opens to whoever holds the function that edits
// it alone, as the dialog did (P28): the catalogue its reference, measures and state; the stock
// setup its barcode and HS code; the accountant its cost. Whoever holds none of them reads.

import { Field, FormGrid, MoneyField, Stack, Text } from 'faifo-design'
import type { FieldProps } from 'faifo-design'
import type { JSXChild } from '@ketvietlab/ketjs-view'
import { can, domId, money, parseNumber, plain, present, t, typed } from './shared.ts'
import type { Context, WorkspaceVariant } from './types.ts'

/** The page form's name for a variant's own value: the field the save's refusals name too. */
export const variantFieldName = (id: string, field: string) => `variants.${id}.${field}`
const packagingName = (id: string, uomId: string) => variantFieldName(id, `packaging.${uomId}`)

const lineOpen = (c: Context) => c.data.record.active && !c.busy
/** The catalogue's fields of a variant: its reference, measures and whether it sells. */
const editsGeneral = (c: Context) => can(c, 'saveVariantSetup') && lineOpen(c)
/** The stock setup's: its barcode and HS code. */
const editsStock = (c: Context) => can(c, 'setBarcode') && lineOpen(c)
/** The cost is shown only to who may see costs, and typed by who may set them. */
const seesCost = (c: Context) => can(c, 'money')
const editsCost = (c: Context) => seesCost(c) && can(c, 'setCost') && lineOpen(c)
/** Packaging barcodes by variant, where no packaging grid of the page already holds them. */
const packagingRows = (c: Context) =>
  c.data.packagingGrid || !(c.data.packagings ?? []).length ? [] : (c.data.packagings ?? [])
const editsPackaging = (c: Context) => can(c, 'packagingBarcodes') && lineOpen(c)

/** A weight or volume read aloud, with enough digits that a small stored value (0.0012 m³) reads as stored. */
const measureText = (c: Context, value: unknown) => typed(c, value, 6)
const sameNumber = (next: string | null, saved: unknown, blank: number | null) => {
  const a = next === null ? blank : Number(next)
  const b = present(saved) ? Number(saved) : blank
  return a === b
}

/** A field shown, not edited: its label above its value, as on the rest of the page. */
const readField = (id: string, label: string, value: string, help?: string | null): JSXChild =>
  Field({ id, name: `${id}.read`, label, control: Text({ children: value || '—' }), help: help ?? null })

/** A titled group of the line, as its manufacturing part is titled. */
const group = (title: string, body: JSXChild): JSXChild =>
  Stack({ gap: 'column', items: [Text({ as: 'h3', variant: 'headingSm', children: title }), body] })
const grid = (items: JSXChild[]): JSXChild => FormGrid({ columns: 3, items: items.filter(Boolean) })

/**
 * The variant's own fields, grouped: identification, price, packaging and shipping. The price
 * field is the page's own (`variantPrice.<key>`, saved with the page since P27) and comes in whole.
 */
export const variantFieldGroups = (
  c: Context,
  row: WorkspaceVariant,
  priceField: JSXChild,
): { active: JSXChild; groups: JSXChild[] } => {
  const id = domId(row.id)
  const input = (field: string, value: string, extra: Partial<FieldProps>): JSXChild => {
    const name = variantFieldName(row.id, field)
    return Field({
      id: `product-${id}-${field}`,
      name,
      label: t(c, `field.${field}`),
      value: c.draft(name, value),
      error: c.fieldError(name),
      disabled: c.busy,
      ...extra,
    })
  }
  const general = editsGeneral(c)
  const stock = editsStock(c)
  const identity = grid([
    general
      ? input('defaultCode', row.defaultCode ?? '', { maxLength: 20, width: 'sm' })
      : readField(`product-${id}-defaultCode`, t(c, 'field.defaultCode'), row.defaultCode ?? ''),
    stock
      ? input('barcode', row.barcode ?? '', { inputMode: 'numeric', maxLength: 14, width: 'sm' })
      : readField(`product-${id}-barcode`, t(c, 'field.barcode'), row.barcode ?? '', t(c, 'barcodeSetup')),
    stock
      ? input('hsCode', row.hsCode ?? '', {
          inputMode: 'numeric',
          maxLength: 13,
          width: 'sm',
          help: t(c, 'variantHsHelp'),
        })
      : readField(`product-${id}-hsCode`, t(c, 'field.hsCode'), row.hsCode ?? '', t(c, 'hsSetup')),
  ])
  const costName = variantFieldName(row.id, 'costPrice')
  let cost: JSXChild = null
  if (seesCost(c)) {
    cost = editsCost(c) ? (
      <MoneyField
        id={`product-${id}-costPrice`}
        name={costName}
        label={t(c, 'field.costPrice')}
        locale={c.data.lang}
        width="sm"
        value={c.draft(costName, plain(row.costPrice))}
        help={t(c, 'costHelp')}
        error={c.fieldError(costName)}
        disabled={c.busy}
      />
    ) : (
      readField(`product-${id}-costPrice`, t(c, 'field.costPrice'), money(c, row.costPrice))
    )
  }
  const measure = (field: 'weight' | 'volume', suffix: string) =>
    general
      ? input(field, plain(row[field]), {
          type: 'decimal',
          inputMode: 'decimal',
          numberLocale: c.data.lang,
          align: 'end',
          suffix,
          maxLength: 12,
          width: 'sm',
        })
      : readField(
          `product-${id}-${field}`,
          t(c, `field.${field}`),
          present(row[field]) ? `${measureText(c, row[field])} ${suffix}` : '',
        )
  const packaging = packagingRows(c).map((unit) => {
    const name = packagingName(row.id, unit.id)
    const saved = row.packagingBarcodes?.[unit.id] ?? ''
    const label = `${t(c, 'packagingBarcode')} · ${unit.name}`
    return editsPackaging(c)
      ? Field({
          id: `product-${id}-packaging-${domId(unit.id)}`,
          name,
          label,
          inputMode: 'numeric',
          maxLength: 14,
          width: 'sm',
          value: c.draft(name, saved),
          error: c.fieldError(name),
          disabled: c.busy,
        })
      : readField(`product-${id}-packaging-${domId(unit.id)}`, label, saved)
  })
  const activeName = variantFieldName(row.id, 'active')
  // Shown to whoever may change it; the line's badge already tells every reader its state.
  const active = general
    ? Field({
        id: `product-${id}-active`,
        name: activeName,
        label: t(c, 'variantActive'),
        type: 'checkbox',
        submitValue: '1',
        checked: c.draftChecked(activeName, '1', row.active),
        error: c.fieldError(activeName),
        disabled: c.busy,
      })
    : null
  return {
    active,
    groups: [
      group(t(c, 'variantGroup.identity'), identity),
      group(t(c, 'variantGroup.price'), grid([priceField, cost])),
      group(
        t(c, 'variantGroup.shipping'),
        grid([measure('weight', 'kg'), measure('volume', 'm³'), ...packaging]),
      ),
    ],
  }
}

/** Every name a refusal of a variant's own fields may carry, to open its line on it. */
export const variantOwnFieldNames = (c: Context, id: string) => [
  ...['defaultCode', 'barcode', 'hsCode', 'weight', 'volume', 'active', 'costPrice'].map((field) =>
    variantFieldName(id, field),
  ),
  variantFieldName(id, 'packaging'),
  ...packagingRows(c).map((unit) => packagingName(id, unit.id)),
  `variants.${id}`,
]

/**
 * What the save sends of each variant: the fields on the form that this reader may edit and that
 * differ from what is stored. A variant with nothing changed is left out, and so is `variants`.
 */
export const variantFieldsInput = (form: FormData, c: Context): Record<string, unknown> => {
  if (!c.data.hasVariants || !c.data.variantSetup) return {}
  const lang = c.data.lang
  const text = (name: string) => String(form.get(name) ?? '').trim()
  const patches = (c.data.variants ?? []).flatMap((row) => {
    const name = (field: string) => variantFieldName(row.id, field)
    const patch: Record<string, unknown> = {}
    // The catalogue's fields travel together; the reference marks that they were drawn.
    if (editsGeneral(c) && form.has(name('defaultCode'))) {
      const code = text(name('defaultCode')) || null
      if (code !== (row.defaultCode ?? null)) patch.defaultCode = code
      for (const field of ['weight', 'volume'] as const) {
        // The field holds the stored value whole, so an untouched one compares equal.
        const next = parseNumber(text(name(field)), lang)
        if (!sameNumber(next, row[field], 0)) patch[field] = next ?? '0'
      }
      const sells = ['1', 'on', 'true'].includes(String(form.get(name('active')) ?? ''))
      if (sells !== row.active) patch.active = sells
    }
    if (editsStock(c)) {
      if (form.has(name('barcode'))) {
        const barcode = text(name('barcode')) || null
        if (barcode !== (row.barcode ?? null)) patch.barcode = barcode
      }
      if (form.has(name('hsCode'))) {
        const hs = text(name('hsCode')).replace(/[\s.]/gu, '') || null
        if (hs !== ((row.hsCode ?? '').replace(/[\s.]/gu, '') || null))
          patch.hsCode = text(name('hsCode')) || null
      }
    }
    if (editsCost(c) && form.has(name('costPrice'))) {
      const next = parseNumber(text(name('costPrice')), lang)
      // A cost is never emptied: an empty field keeps the one stored, as the dialog did.
      if (next !== null && !sameNumber(next, row.costPrice, null)) patch.costPrice = next
    }
    if (editsPackaging(c)) {
      const units = packagingRows(c).filter((unit) => form.has(packagingName(row.id, unit.id)))
      const changed = units.some(
        (unit) => text(packagingName(row.id, unit.id)) !== (row.packagingBarcodes?.[unit.id] ?? ''),
      )
      if (changed)
        patch.packagingBarcodes = Object.fromEntries(
          units.map((unit) => [unit.id, text(packagingName(row.id, unit.id)) || null]),
        )
    }
    return Object.keys(patch).length ? [{ id: row.id, ...patch }] : []
  })
  return patches.length ? { variants: patches } : {}
}
