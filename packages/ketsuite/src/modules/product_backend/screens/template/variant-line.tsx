// What a variant's line on the product page holds besides its price and facts: the ratio it is
// counted by (typed here, saved with the page), its own pictures (a picture grid that uploads on
// choosing), and what manufacturing holds of it (its bill of materials, made to order). Each part
// shows only where the page's read brought its facts; a deployment without them sees none.

import { Badge, DescriptionList, Field, FormGrid, formatLocaleNumber, Link, Stack, Text } from 'faifo-design'
import type { FieldProps, RelationManager, RelationSelectConfig } from 'faifo-design'
import type { JSXChild } from '@ketvietlab/ketjs-view'
import { recordIsland } from '../../../../ui/client/record-runtime.tsx'
import { pictureGrid } from '../picture-grid.tsx'
import { can, domId, parseNumber, plain, t } from './shared.ts'
import type { Context, WorkspaceVariant } from './types.ts'
import { madeToOrder, type VariantBom } from './variant-facts.ts'

/** The page form's names for a variant's own values, so a refusal names the field it refused. */
export const countName = (id: string, key: 'pieces' | 'unit' | 'weight') => `variantCount.${id}.${key}`
export const makeToOrderName = (id: string) => `makeToOrder.${id}`
/** The forms the pictures send with: outside the page form, which they are drawn in. */
export const IMAGE_ADD_FORM = 'product-image-add'
export const IMAGE_REMOVE_FORM = 'product-image-remove'
export const variantImageForm = (id: string) => `product-variant-image-${domId(id)}`

/**
 * The variants that have a line: the product's combinations, or, for a product without attributes,
 * its one default variant (its line carries what is the variant's own: count ratio, manufacturing).
 */
export const lineVariants = (c: Context): WorkspaceVariant[] => {
  if (c.data.hasVariants && (c.data.variants ?? []).length) return c.data.variants ?? []
  return defaultLineVariant(c) ? [defaultLineVariant(c)!] : []
}
export const defaultLineVariant = (c: Context): WorkspaceVariant | null => {
  const id = c.data.record.defaultVariantId
  if (c.data.hasVariants || !id) return null
  if (!c.data.countSetup?.variants[id] && !c.data.variantManufacturing?.variants[id]) return null
  return {
    id,
    label: c.data.record.name,
    defaultCode: c.data.record.defaultCode,
    barcode: c.data.record.barcode ?? null,
    weight: c.data.record.weight ?? null,
    volume: c.data.record.volume ?? null,
    active: c.data.record.active,
    price: c.data.record.listPrice,
    costPrice: c.data.record.costPrice ?? null,
    image: c.data.images[0]?.attachmentId ?? null,
    images: [],
  }
}

const countsFor = (c: Context, variant: WorkspaceVariant | undefined) =>
  variant && c.data.countSetup ? (c.data.countSetup.variants[variant.id] ?? null) : null

/** Whether this reader types the variant's count ratio on its line. */
const countEditable = (c: Context, variant: WorkspaceVariant) =>
  Boolean(c.data.countSetup?.canConfigure) &&
  c.data.permissions.saveRecord === true &&
  c.data.record.active &&
  variant.active

const shownCount = (c: Context, variant: WorkspaceVariant) => {
  const count = countsFor(c, variant)
  return count?.enabled
    ? {
        pieces: plain(count.pieces),
        unit: count.countUnitId ?? '',
        weight: plain(count.productWeight),
      }
    : { pieces: '', unit: '', weight: '' }
}

/** The count ratio's three fields, or the ratio read aloud for whoever may not change it. */
export const variantCountFields = (c: Context, variant: WorkspaceVariant | undefined): JSXChild => {
  const setup = c.data.countSetup
  const count = countsFor(c, variant)
  if (!setup || !variant || !count) return null
  const shown = shownCount(c, variant)
  const unit = c.data.uomName ?? ''
  if (!countEditable(c, variant)) {
    if (!count.enabled) return null
    const written = (value: string) => formatLocaleNumber(value, c.data.lang)
    const label = setup.units.find((option) => option.value === count.countUnitId)?.label ?? ''
    return Field({
      id: `product-${domId(variant.id)}-countRatio`,
      name: `${countName(variant.id, 'pieces')}.read`,
      label: t(c, 'count.ratio'),
      control: Text({
        children: `${written(shown.pieces)} ${label} = ${written(shown.weight)} ${unit}`.trim(),
      }),
    })
  }
  const props = (key: 'pieces' | 'unit' | 'weight', extra: Partial<FieldProps>): FieldProps => {
    const name = countName(variant.id, key)
    return {
      id: `product-${domId(variant.id)}-count-${key}`,
      name,
      label: t(c, `count.${key}`),
      value: c.draft(name, shown[key]),
      error: c.fieldError(name),
      disabled: c.busy,
      ...extra,
    }
  }
  // The design system's localized number field, as NumberField draws it.
  const decimal = { type: 'decimal', inputMode: 'decimal', numberLocale: c.data.lang } as const
  const field = (key: 'pieces' | 'weight', extra: Partial<FieldProps>) => Field(props(key, extra))
  // A unit no longer offered stays chosen until another is picked.
  const held =
    count.countUnitId && !setup.units.some((option) => option.value === count.countUnitId)
      ? [{ value: count.countUnitId, label: count.countUnitId }]
      : []
  const unitField = Field(
    countUnitField(c, variant, props('unit', { width: 'md' }), [...setup.units, ...held]),
  )
  return Stack({
    gap: 'compact',
    items: [
      FormGrid({
        columns: 3,
        items: [
          field('pieces', { ...decimal, width: 'xs', align: 'end', maxLength: 14 }),
          unitField,
          field('weight', { ...decimal, width: 'sm', align: 'end', maxLength: 14, suffix: unit }),
        ],
      }),
      Text({
        variant: 'bodySm',
        tone: 'muted',
        children: t(c, countUnitCreates(c) ? 'count.createHelp' : 'count.help'),
      }),
    ],
  })
}

/** Whether this reader's count unit picker offers to create the unit typed in it. */
const countUnitCreates = (c: Context) =>
  c.data.permissions.listUoms === true && c.data.permissions.createUom === true && !c.busy

/**
 * The unit the pieces are counted in, as a picker (owner 03/12/2026): it lists the units the count
 * read offers (every active unit but the product's own, the rule the save keeps) and, for whoever
 * may create a unit, offers a typed name that exists nowhere as a new unit, made by
 * `uom.createUnit` (a reference unit of its own, which the count rule accepts as it is) and chosen
 * at once; the record runtime reads the page again and keeps what is being edited. Its first
 * choice, "Not counted", empties it: with the other two empty, the save turns counting off, as the
 * select's empty option did. The product's own unit stays out of the server search too.
 */
const countUnitField = (
  c: Context,
  variant: WorkspaceVariant,
  base: FieldProps,
  units: Array<{ value: string; label: string }>,
): FieldProps => {
  const none = t(c, 'count.none')
  const own = c.data.record.uomId
  const creates = countUnitCreates(c)
  const manager: RelationManager | undefined =
    c.data.permissions.listUoms === true
      ? {
          listFunction: 'uom.listUnits',
          ...(own ? { excludeIds: [own] } : {}),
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
    name: countName(variant.id, 'unit'),
    ariaLabel: base.label,
    triggerId: base.id,
    invalid: Boolean(base.error),
    describedBy: base.error ? `${base.id}-error` : null,
    value: (base.value as string) || null,
    disabled: base.disabled === true,
    options: [{ value: '', label: none }, ...units],
    labels: {
      choose: none,
      search: c.t('backend.relation.search'),
      more: c.t('backend.relation.more'),
      noRecords: c.t('backend.relation.noRecords'),
      loading: c.t('backend.relation.loading'),
      loadError: c.t('backend.relation.loadError'),
      dialogTitle: c.t('product_backend.relation.units'),
      close: c.t('backend.relation.close'),
      select: c.t('backend.relation.select'),
      create: c.t('backend.relation.create'),
      edit: c.t('backend.relation.edit'),
      save: c.t('backend.relation.save'),
      cancel: c.t('backend.relation.cancel'),
      remove: c.t('backend.relation.remove'),
      confirmRemove: c.t('backend.relation.confirmRemove'),
      retry: c.t('backend.relation.retry'),
      clear: c.t('backend.relation.clear'),
      chosen: c.t('backend.relation.chosen'),
      createTitle: t(c, 'count.unitCreateTitle'),
      createNamed: t(c, 'p27.createNamed'),
    },
    ...(manager ? { manager } : {}),
  }
  return { ...base, control: recordIsland('backend.relation-select', { id: base.id, config }) }
}

/** The ratios this save changes, each with the setup it was read with. */
export const variantCountInput = (form: FormData, c: Context): Record<string, unknown> => {
  const setup = c.data.countSetup
  if (!setup?.canConfigure || c.data.permissions.saveRecord !== true) return {}
  const changes = lineVariants(c).flatMap((variant) => {
    const count = setup.variants[variant.id]
    if (!count || !form.has(countName(variant.id, 'pieces'))) return []
    const posted = (key: 'pieces' | 'unit' | 'weight') => String(form.get(countName(variant.id, key)) ?? '')
    const shown = shownCount(c, variant)
    const number = (key: 'pieces' | 'weight') => parseNumber(posted(key), c.data.lang)
    const same =
      number('pieces') === (shown.pieces || null) &&
      posted('unit') === shown.unit &&
      number('weight') === (shown.weight || null)
    if (same) return []
    return [
      {
        productId: variant.id,
        pieces: number('pieces'),
        countUnitId: posted('unit') || null,
        weight: number('weight'),
        expectedState: count.state,
      },
    ]
  })
  return changes.length ? { variantCounts: changes } : {}
}

/** The names a refusal of a variant's own values can carry, to open its line on them. */
export const variantFieldNames = (id: string) => [
  countName(id, 'pieces'),
  countName(id, 'unit'),
  countName(id, 'weight'),
  makeToOrderName(id),
]

// ── Pictures ─────────────────────────────────────────────────────────────────
// The grid itself is the module's (../picture-grid.tsx); the template page decides who adds, who
// takes off and who reorders, and an archived product changes none of them.

const templatePictureGrid = (
  c: Context,
  props: Pick<
    Parameters<typeof pictureGrid>[1],
    'id' | 'name' | 'label' | 'form' | 'help' | 'images' | 'cover'
  >,
): JSXChild =>
  pictureGrid(c, {
    ...props,
    removeForm: IMAGE_REMOVE_FORM,
    adds: can(c, 'uploadImage') && c.data.record.active,
    removes: can(c, 'removeImage') && c.data.record.active,
    reorders: can(c, 'reorderImage') && c.data.record.active,
  })

export const productPictureGrid = (c: Context): JSXChild =>
  templatePictureGrid(c, {
    id: 'product-image-file',
    name: 'image',
    label: t(c, 'picture.productImages'),
    form: IMAGE_ADD_FORM,
    help: t(c, 'picture.help'),
    images: c.data.images,
    cover: true,
  })

export const variantPictureGrid = (c: Context, variant: WorkspaceVariant | undefined): JSXChild =>
  variant
    ? templatePictureGrid(c, {
        id: `product-variant-image-file-${domId(variant.id)}`,
        name: 'variantImage',
        label: t(c, 'picture.variantImages'),
        form: variantImageForm(variant.id),
        help: t(c, 'picture.variantHelp'),
        images: variant.images ?? [],
        cover: false,
      })
    : null

// ── Manufacturing ────────────────────────────────────────────────────────────

const bomHref = (bom: VariantBom) => `/admin/manufacturing/boms/${encodeURIComponent(bom.id)}`

const stateBadge = (c: Context, bom: VariantBom | null) => {
  let tone: 'neutral' | 'positive' | 'warning' = 'neutral'
  if (bom) tone = bom.state === 'active' ? 'positive' : 'warning'
  return <Badge label={t(c, `mfg.state.${bom?.state ?? 'none'}`)} tone={tone} size="small" />
}

/** The badge a variant's closed line carries: what manufacturing holds of it, at a glance. */
export const variantManufacturingBadge = (c: Context, variant: WorkspaceVariant | undefined): JSXChild => {
  const facts = variant ? c.data.variantManufacturing?.variants[variant.id] : undefined
  return facts && variant?.active ? stateBadge(c, facts.bom) : null
}

/** Whether the switch is drawn for this variant: the bill of materials in use does not decide it. */
const ownsMakeToOrder = (c: Context, bom: VariantBom | null) =>
  Boolean(c.data.variantManufacturing?.canMakeToOrder) &&
  c.data.permissions.saveRecord === true &&
  c.data.record.active &&
  !(bom?.state === 'active' && bom.toOrder)

/**
 * The variant's bill of materials (opened in a new tab: the page may hold unsaved edits), its state
 * and batch, and whether a sale makes it to order; a variant without one shows only the switch and,
 * for whoever may, a link to make one (the line's badge says it has none).
 */
export const variantManufacturingSection = (c: Context, variant: WorkspaceVariant | undefined): JSXChild => {
  const manufacturing = c.data.variantManufacturing
  const facts = variant ? manufacturing?.variants[variant.id] : undefined
  if (!manufacturing || !variant || !facts || !variant.active) return null
  const bom = facts.bom
  const toOrder = madeToOrder(facts)
  const name = makeToOrderName(variant.id)
  const switchable = ownsMakeToOrder(c, bom)
  const byBom = bom?.state === 'active' && bom.toOrder
  const toOrderField = switchable
    ? Field({
        id: `product-${domId(variant.id)}-makeToOrder`,
        name,
        label: t(c, 'mfg.toOrder'),
        type: 'switch',
        value: 'true',
        checked: c.draftChecked(name, 'true', toOrder),
        disabled: c.busy,
        error: c.fieldError(name),
        help: t(c, 'mfg.toOrderHelp'),
      })
    : Field({
        id: `product-${domId(variant.id)}-makeToOrder`,
        name: `${name}.read`,
        label: t(c, 'mfg.toOrder'),
        control: Text({ children: t(c, toOrder ? 'mfg.yes' : 'mfg.no') }),
        help: byBom ? t(c, 'mfg.toOrderByBom', { code: bom?.code ?? '' }) : null,
      })
  const create = manufacturing.canCreate
    ? Link({
        label: t(c, 'mfg.create'),
        href: `/admin/manufacturing/boms/new?productId=${encodeURIComponent(variant.id)}`,
        target: '_blank',
      })
    : undefined
  return Stack({
    gap: 'column',
    items: [
      Text({ as: 'h3', variant: 'headingSm', children: t(c, 'mfg.title') }),
      Stack({
        items: [
          bom
            ? DescriptionList({
                columns: 'auto',
                items: [
                  {
                    id: 'billOfMaterials',
                    label: t(c, 'mfg.bom'),
                    value: Link({
                      label: t(c, 'mfg.bomVersion', {
                        code: bom.code ?? bom.id,
                        version: String(bom.version),
                      }),
                      href: bomHref(bom),
                      target: '_blank',
                    }),
                  },
                  { id: 'status', label: t(c, 'mfg.status'), value: stateBadge(c, bom) },
                  {
                    id: 'quantity',
                    label: t(c, 'mfg.batch'),
                    value:
                      `${formatLocaleNumber(plain(bom.quantity), c.data.lang)} ${c.data.uomName ?? ''}`.trim(),
                  },
                ],
              })
            : null,
          toOrderField,
          bom ? null : create,
        ],
      }),
    ],
  })
}

/** The products this save adds to or drops from those made to order without a bill of materials. */
export const makeToOrderChanges = (form: FormData, c: Context) => {
  const manufacturing = c.data.variantManufacturing
  const added: string[] = []
  const removed: string[] = []
  for (const variant of lineVariants(c)) {
    const facts = manufacturing?.variants[variant.id]
    if (!facts || !variant.active || !ownsMakeToOrder(c, facts.bom)) continue
    // A line not drawn on the form (a combination being dropped) leaves its product as it is.
    if (!form.has(`${makeToOrderName(variant.id)}.__drawn`)) continue
    const on = form.has(makeToOrderName(variant.id))
    if (on && !facts.listed) added.push(variant.id)
    if (!on && facts.listed) removed.push(variant.id)
  }
  return { added, removed }
}

/**
 * An unticked switch posts nothing, so the page form says which lines carry one: a line without a
 * switch (the bill of materials decides, or the reader may not change the list) leaves its product
 * as it is.
 */
export const makeToOrderDrawn = (c: Context): Record<string, string> => {
  const manufacturing = c.data.variantManufacturing
  return Object.fromEntries(
    lineVariants(c)
      .filter((variant) => {
        const facts = manufacturing?.variants[variant.id]
        return facts && variant.active && ownsMakeToOrder(c, facts.bom)
      })
      .map((variant) => [`${makeToOrderName(variant.id)}.__drawn`, '1']),
  )
}

/**
 * The switches the save sends with the page (`product.saveRecord`'s `makeToOrder`, written in its
 * transaction): only when one changed, so a page without a switch sends nothing of manufacturing.
 */
export const makeToOrderInput = (form: FormData, c: Context): Record<string, unknown> => {
  const { added, removed } = makeToOrderChanges(form, c)
  return added.length + removed.length > 0 ? { makeToOrder: { added, removed } } : {}
}
