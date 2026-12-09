import type { RecordDefinition } from '../../../../ui/client/record-runtime.tsx'
import { shelfLifeFields } from '../../../stock/lot-policy.ts'
import { inventoryTrackingInput } from './inventory-tracking.ts'
import { packagingGridInput } from './packaging-grid.tsx'
import { postedPictureOrder } from '../picture-grid.tsx'
import { postedSupplierGrid } from './supplier-grid.tsx'
import { variantFieldsInput } from './variant-fields.tsx'
import { makeToOrderInput, variantCountInput } from './variant-line.tsx'
import { variantPageInput } from './variants-card.tsx'
import { isCombo } from './fields.tsx'
import { can, parseNumber, present, seesMoney, t } from './shared.ts'
import { levelProducts } from './stock-levels.ts'
import type { Context, TemplateModalData } from './types.ts'

const uuid = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`

/**
 * The id a create-like command mints for its new record. Kept until the command
 * succeeds, so a retry after a refused side step addresses the record already made
 * instead of making a second one; read again when its page opens afresh.
 */
const minted = () => {
  let id: string | null = null
  return {
    get: (): string => {
      id ??= uuid()
      return id
    },
    take: (): string | null => {
      const value = id
      id = null
      return value
    },
    reset: (): void => {
      id = null
    },
  }
}
export const createdTemplate = minted()

const text = (form: FormData, name: string): string => String(form.get(name) ?? '').trim()
const checked = (form: FormData, name: string): boolean =>
  ['1', 'on', 'true'].includes(String(form.get(name) ?? ''))
const numberOf = (form: FormData, name: string, c: Context): string | null =>
  parseNumber(text(form, name), c.data.lang)

const trackingSetup = (form: FormData, c: Context): Record<string, unknown> => {
  if (c.data.inventoryTracking !== 'combined') {
    return { isStorable: checked(form, 'isStorable'), tracking: text(form, 'tracking') || 'none' }
  }
  if (form.has('inventoryTracking') && (c.creating || c.data.record.tracking !== 'serial')) {
    return inventoryTrackingInput(text(form, 'inventoryTracking'))
  }
  return {}
}

/** The stock setup the page sends, when stock is installed and the viewer may set it. */
const inventoryInput = (form: FormData, c: Context): Record<string, unknown> => {
  if (isCombo(c) || !c.data.stockEnabled || !can(c, 'configureStock')) return {}
  if (c.data.inventoryTracking === 'combined' && c.draft('type', c.data.record.type) !== 'goods') return {}
  const shelfLife = shelfLifeFields
    .filter((field) => form.has(field))
    .map((field) => {
      const raw = text(form, field)
      if (!raw) return [field, null]
      const value = Number(numberOf(form, field, c))
      return [field, Number.isFinite(value) ? value : raw]
    })
  return {
    ...(!c.data.record.stockLocked ? trackingSetup(form, c) : {}),
    ...Object.fromEntries(shelfLife),
  }
}
const changedCost = (form: FormData, c: Context, saved: string | null | undefined): boolean => {
  // A form without the field (not rendered, or disabled) leaves the cost as it is.
  if (isCombo(c) || c.data.record.stockLocked || !form.has('costPrice')) return false
  const next = numberOf(form, 'costPrice', c)
  return next === null
    ? present(saved)
    : saved === null || saved === undefined || Number(next) !== Number(saved)
}

export const commands: NonNullable<RecordDefinition<TemplateModalData>['commands']> = {
  saveSuppliers: {
    fn: 'purchase.applyProductSupplierGrid',
    issueField: () => 'supplierChanges',
    input: (form, c) => ({
      templateId: c.id,
      expectedRevision: c.data.suppliers?.revision,
      changes: postedSupplierGrid(form),
    }),
    after: 'reload',
  },
  create: {
    fn: 'product.saveRecord',
    input: (form, c) => ({
      id: createdTemplate.get(),
      ...(c.data.duplicateSourceId ? { duplicateSourceId: c.data.duplicateSourceId } : {}),
      name: text(form, 'name'),
      type: text(form, 'type') || 'goods',
      uomId: text(form, 'uomId') || null,
      categoryId: text(form, 'categoryId') || null,
      tagIds: text(form, 'tagIds').split(',').filter(Boolean),
      ...(isCombo(c) ? { comboIds: text(form, 'comboIds').split(',').filter(Boolean) } : {}),
      brandId: text(form, 'brandId') || null,
      description: text(form, 'description') || null,
      defaultCode: text(form, 'defaultCode') || null,
      // A locked barcode is not submitted: the server refuses a change it may not make.
      ...(can(c, 'setBarcode') ? { barcode: text(form, 'barcode') || null } : {}),
      saleOk: checked(form, 'saleOk'),
      purchaseOk: checked(form, 'purchaseOk'),
      saleVariantMode: isCombo(c) ? 'inline' : text(form, 'saleVariantMode') || 'inline',
      saleDelay: text(form, 'saleDelay') === '' ? null : Number(text(form, 'saleDelay')),
      ...(c.data.saleWarningsOn && can(c, 'save') ? { saleWarning: text(form, 'saleWarning') || null } : {}),
      listPrice: numberOf(form, 'listPrice', c) ?? '0',
      compareAtPrice: numberOf(form, 'compareAtPrice', c),
      weight: numberOf(form, 'weight', c),
      volume: numberOf(form, 'volume', c),
      ...(can(c, 'setBarcode') && form.has('hsCode') ? { hsCode: text(form, 'hsCode') || null } : {}),
      origin: text(form, 'origin') || null,
      ...(!isCombo(c) && seesMoney(c) && can(c, 'setCost') && numberOf(form, 'costPrice', c) !== null
        ? { costPrice: numberOf(form, 'costPrice', c) }
        : {}),
      ...inventoryInput(form, c),
      ...(c.data.accounts && can(c, 'setAccounts')
        ? {
            incomeAccountId: text(form, 'incomeAccountId') || null,
            expenseAccountId: text(form, 'expenseAccountId') || null,
          }
        : {}),
      ...(c.data.tax && can(c, 'setTax')
        ? {
            taxId: text(form, 'taxId') || null,
            organisationTaxId: text(form, 'organisationTaxId') || null,
          }
        : {}),
    }),
    also: [
      {
        // A duplicate makes the source's variants on the new product: new codes from its
        // own reference, the source variants' HS codes, no barcode, no cost. A retry
        // replays the idempotent create first.
        fn: 'product.configureAttributes',
        when: (c) => (c.data.duplicateLines ?? []).length > 0,
        input: (_form, c) => ({
          templateId: createdTemplate.get(),
          lines: c.data.duplicateLines,
          ...(c.data.duplicateSourceId ? { duplicateSourceId: c.data.duplicateSourceId } : {}),
        }),
      },
    ],
    after: 'open',
    created: () => createdTemplate.take(),
  },
  save: {
    // One command for the three field groups: each is sent only when this viewer may
    // edit it, and the server writes them together or not at all.
    fn: 'product.saveRecord',
    issueField: (field) => (field === 'lines' || field.startsWith('lines.') ? 'attributeLines' : field),
    input: (form, c) => ({
      id: c.id,
      expectedRevisionId: c.data.record.revisionId,
      type: text(form, 'type') || c.data.record.type,
      ...(can(c, 'save')
        ? {
            name: text(form, 'name'),
            // A locked unit is not submitted: leaving it out keeps the one saved.
            ...(c.data.uomLocked ? {} : { uomId: text(form, 'uomId') || null }),
            categoryId: text(form, 'categoryId') || null,
            tagIds: text(form, 'tagIds').split(',').filter(Boolean),
            ...(isCombo(c) ? { comboIds: text(form, 'comboIds').split(',').filter(Boolean) } : {}),
            brandId: text(form, 'brandId') || null,
            description: text(form, 'description') || null,
            saleOk: checked(form, 'saleOk'),
            purchaseOk: checked(form, 'purchaseOk'),
            saleVariantMode: isCombo(c) ? 'inline' : text(form, 'saleVariantMode') || 'inline',
            saleDelay: text(form, 'saleDelay') === '' ? null : Number(text(form, 'saleDelay')),
            ...(c.data.saleWarningsOn && can(c, 'save')
              ? { saleWarning: text(form, 'saleWarning') || null }
              : {}),
            listPrice: numberOf(form, 'listPrice', c) ?? '0',
            compareAtPrice: numberOf(form, 'compareAtPrice', c),
            origin: text(form, 'origin') || null,
          }
        : // Locked general fields post nothing; the saved name stands in for them.
          { name: c.data.record.name }),
      // The HS code is stock setup: sent by who may set it up, left as saved otherwise.
      ...(can(c, 'setBarcode') && form.has('hsCode') ? { hsCode: text(form, 'hsCode') || null } : {}),
      // With variants, each carries its own reference, barcode and measures.
      ...(c.data.hasVariants
        ? {}
        : {
            ...(can(c, 'save')
              ? {
                  defaultCode: text(form, 'defaultCode') || null,
                  weight: numberOf(form, 'weight', c),
                  volume: numberOf(form, 'volume', c),
                }
              : {}),
            ...(can(c, 'setBarcode') ? { barcode: text(form, 'barcode') || null } : {}),
          }),
      ...(seesMoney(c) &&
      can(c, 'setCost') &&
      !c.data.hasVariants &&
      c.data.record.defaultVariantId &&
      changedCost(form, c, c.data.record.costPrice)
        ? { costPrice: numberOf(form, 'costPrice', c) }
        : {}),
      ...inventoryInput(form, c),
      ...packagingGridInput(form, c),
      ...variantPageInput(form, c),
      // Each variant's own fields, typed on its line (T-35), written in this save's transaction.
      ...variantFieldsInput(form, c),
      // Each variant's count ratio, written in this save's transaction by the deployment's count module.
      ...variantCountInput(form, c),
      // The "Made to order" switches, written in the same transaction by manufacturing.
      ...makeToOrderInput(form, c),
      ...(c.data.accounts && can(c, 'setAccounts')
        ? {
            incomeAccountId: text(form, 'incomeAccountId') || null,
            expenseAccountId: text(form, 'expenseAccountId') || null,
          }
        : {}),
      ...(c.data.tax && can(c, 'setTax')
        ? {
            taxId: text(form, 'taxId') || null,
            organisationTaxId: text(form, 'organisationTaxId') || null,
          }
        : {}),
    }),
    // A refusal may mean someone saved first: read the revision again, keep the typing.
    refreshOnRefusal: true,
    after: 'refresh',
  },
  archive: {
    fn: 'product.archiveTemplate',
    input: (form, c) => ({
      locale: c.data.lang,
      id: c.id,
      active: false,
      reason: text(form, 'reason'),
      expectedRevisionId: c.data.record.revisionId,
      confirmed: true,
    }),
    after: 'reload',
  },
  restore: {
    fn: 'product.archiveTemplate',
    input: (_form, c) => ({
      locale: c.data.lang,
      id: c.id,
      active: true,
      expectedRevisionId: c.data.record.revisionId,
      confirmed: true,
    }),
    after: 'reload',
  },
  // A new image becomes the cover; the others stay in the gallery behind it.
  addImage: {
    fn: 'product_media.attachMedia',
    upload: {
      image: (_form, c) => ({
        resModel: 'product.Template',
        resId: c.id,
        resField: 'media',
        public: 'false',
      }),
    },
    input: (_form, c, uploads) => ({
      id: uploads.image?.id ?? '',
      attachmentId: uploads.image?.id ?? '',
      templateId: c.id,
      alt: uploads.image?.name ?? null,
      primary: true,
    }),
    // In place: the page's unsaved edits stay as typed.
    after: 'refresh',
  },
  // A variant's picture is its own: the newest becomes the one its line and its orders show.
  addVariantImage: {
    fn: 'product_media.attachMedia',
    upload: {
      variantImage: (form) => ({
        resModel: 'product.Product',
        resId: text(form, 'productId'),
        resField: 'media',
        public: 'false',
      }),
    },
    input: (form, _c, uploads) => ({
      id: uploads.variantImage?.id ?? '',
      attachmentId: uploads.variantImage?.id ?? '',
      productId: text(form, 'productId'),
      alt: uploads.variantImage?.name ?? null,
      primary: true,
    }),
    after: 'refresh',
  },
  // The picture grid's Remove names the picture on its form; taking it off asks first.
  removeImage: {
    fn: 'product_media.removeMedia',
    confirm: (c) => t(c, 'removeImageBody'),
    input: (form) => ({ id: text(form, 'mediaId') }),
    after: 'refresh',
  },
  // The grids' Move handles post every saved picture once, in the new order.
  reorderImages: {
    fn: 'product_media.reorderMedia',
    input: (form, c) => ({ templateId: c.id, ids: postedPictureOrder(form) }),
    after: 'refresh',
  },
  reorderVariantImages: {
    fn: 'product_media.reorderMedia',
    input: (form) => ({ productId: text(form, 'productId'), ids: postedPictureOrder(form) }),
    after: 'refresh',
  },
  addPackaging: {
    fn: 'product.addTemplateUom',
    input: (form, c) => ({ templateId: c.id, uomId: text(form, 'uomId') }),
    also: [
      {
        fn: 'product.setPackagingBarcodes',
        when: (c, form) =>
          !c.data.hasVariants &&
          Boolean(c.data.record.defaultVariantId) &&
          can(c, 'packagingBarcodes') &&
          text(form, 'barcode') !== '',
        input: (form, c) => ({
          productId: c.data.record.defaultVariantId,
          barcodes: [{ uomId: text(form, 'uomId'), barcode: text(form, 'barcode') }],
        }),
      },
    ],
    issueField: (field) => (/^barcodes\.\d+\.barcode$/u.test(field) ? 'barcode' : field),
    after: 'reload',
  },
  packagingBarcode: {
    fn: 'product.setPackagingBarcodes',
    input: (form, c) => ({
      productId: c.data.record.defaultVariantId ?? '',
      barcodes: [{ uomId: c.dialog?.params.id ?? '', barcode: text(form, 'barcode') || null }],
    }),
    issueField: (field) => (/^barcodes\.\d+\.barcode$/u.test(field) ? 'barcode' : field),
    after: 'reload',
  },
  removePackaging: {
    fn: 'product.removeTemplateUom',
    input: (_form, c) => ({ templateId: c.id, uomId: c.dialog?.params.id ?? '' }),
    after: 'reload',
  },
  levels: {
    fn: 'stock.saveProductOrderpoints',
    input: (form, c) => ({
      templateId: c.id,
      warehouseId: c.dialog?.params.id ?? '',
      rules: levelProducts(c).map((product) => ({
        productId: product.id,
        minQuantity: numberOf(form, `min.${product.id}`, c),
        maxQuantity: numberOf(form, `max.${product.id}`, c),
      })),
    }),
    issueField: (field, _form, c) => {
      const match = /^rules\.(\d+)\.(minQuantity|maxQuantity)$/u.exec(field)
      const product = match ? levelProducts(c)[Number(match[1])] : undefined
      return product ? `${match![2] === 'minQuantity' ? 'min' : 'max'}.${product.id}` : field
    },
    after: 'reload',
  },
}
