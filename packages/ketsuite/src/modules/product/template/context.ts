import { readBulkEdits } from '../bulk/history.ts'
import { bulkFieldLabels, type BulkField } from '../bulk/edit.ts'
import { readProductImports } from '../import/history.ts'
import { templateComboIds } from '../combo/template-combos.ts'
import { templateTagIds } from '../tag/policy.ts'
import { categoryPaths } from '../category/tree.ts'
import { shelfLifeFields } from '../../stock/lot-policy.ts'
import { hasPhysicalStock, stockPositionEffects } from '../record/stock-policy.ts'
// The record-modal context for a product template (KetSuite record-modal contract).
//
// The catalogue collection opens a template — and its create action — in a
// client-side modal. One permission-checked read hands that modal the General and
// Variants tabs need: the record or its defaults, the option lists their fields
// offer, the template's attributes-and-variants setup, and what the viewer may do.
// Media (the gallery, uploads) and the description's rich-text controller stay on
// the server-rendered detail page for now — this context does not answer for them.

import { defineFn, desc, eq, from, inArray } from '@ketvietlab/ketjs'
import type { Ctx, FnSpec, Row } from '@ketvietlab/ketjs'
import { templateContextPresentation } from './context-presentation.ts'
import { AUTHORIZATION_EFFECTS, effectiveFunctionKeys } from '../../user/authorization.ts'
import { PRODUCT_TYPES } from '../types.ts'
import { variantSetupOf } from '../variant/setup-read.ts'
import { hasProductMedia, templateImagesOf } from '../record/images.ts'
import { formatNumber } from '../../../ui/number-format.ts'

type Lang = 'vi' | 'en'
type Can = (fn: string) => boolean

const readEffects = AUTHORIZATION_EFFECTS.filter((effect) => !effect.startsWith('write:'))

/** What the actor may call. A superuser (null) may call everything; no actor, nothing. */
const permissionCheck = async (ctx: Ctx): Promise<Can> => {
  const allowed = ctx.actor ? await effectiveFunctionKeys(ctx, ctx.actor) : []
  return (fn) => allowed === null || allowed.includes(fn)
}

const byName = (a: Row, b: Row) =>
  String(a.name ?? '').localeCompare(String(b.name ?? '')) || String(a.id).localeCompare(String(b.id))

const options = (rows: Row[]): Row[] =>
  rows.map((row) => ({ value: String(row.id), label: String(row.name ?? row.id) })).sort(byName)

// A category reads by its full name: two branches may each hold a "Làm sạch".
const categoryOptions = (rows: Row[]): Row[] => {
  const paths = categoryPaths(rows)
  return rows
    .map((row) => ({ value: String(row.id), label: paths.get(String(row.id))! }))
    .sort((a, b) => a.label.localeCompare(b.label, 'vi') || a.value.localeCompare(b.value))
}

const newTemplateRecord = (): Row => ({
  id: '',
  name: '',
  type: 'goods',
  categoryId: null,
  brandId: null,
  uomId: null,
  origin: null,
  description: null,
  listPrice: '0',
  saleOk: true,
  saleVariantMode: 'inline',
  purchaseOk: true,
  saleDelay: null,
  saleWarning: null,
  defaultCode: null,
  barcode: null,
  active: true,
  isStorable: false,
  tracking: 'none',
  compareAtPrice: null,
  hsCode: null,
  weight: null,
  volume: null,
  costPrice: null,
})

const decimalOrNull = (value: unknown): string | null =>
  value === null || value === undefined || String(value).trim() === '' ? null : String(value)

/** A measure reads empty until someone sets it: a stored 0 is the column's default, not a weight. */
const measureOf = (value: unknown): string | null => {
  const text = decimalOrNull(value)
  return text === null || Number(text) === 0 ? null : text
}

type UnitRow = { id: string; name: string; parentPath: string; absoluteFactor: number; active: boolean }

const unitRowsOf = (rows: Row[]): UnitRow[] =>
  rows.map((row) => ({
    id: String(row.id),
    name: String(row.name ?? row.id),
    parentPath: String(row.parentPath ?? ''),
    absoluteFactor: Number(row.absoluteFactor ?? 1) || 1,
    active: row.active !== false,
  }))

const rootOf = (unit: UnitRow): string => unit.parentPath.split('/').filter(Boolean)[0] ?? unit.id

/**
 * Unit choices are labelled by the unit's name alone, as the picker's server search labels
 * them, so typing a unit that exists finds it instead of offering to create it again; what a
 * derived unit counts (6 Chai) is its description. An archived unit stays offered while the
 * product still uses it, so the picker keeps the stored value.
 */
const unitChoices = (units: UnitRow[], current: string | null, lang: Lang) => {
  const byId = new Map(units.map((unit) => [unit.id, unit]))
  const format = (value: number | string) => formatNumber(lang, value, 3)
  return units
    .filter((unit) => unit.active || unit.id === current)
    .map((unit) => {
      const root = byId.get(rootOf(unit))
      return {
        value: unit.id,
        label: unit.name,
        ...(root && root.id !== unit.id
          ? { description: `${format(unit.absoluteFactor / root.absoluteFactor)} ${root.name}` }
          : {}),
      }
    })
    .sort((a, b) => a.label.localeCompare(b.label) || a.value.localeCompare(b.value))
}

/**
 * The product's packagings: the units linked to it, which sales, purchases and the
 * till offer besides its own unit (`sellableProduct`). Each counts in the product's
 * unit (Hộp 6 chai = 6 Chai); `barcode` is the default variant's in that unit.
 */
const packagingsOf = (
  units: UnitRow[],
  uomId: string | null,
  linked: string[],
  barcodeOf: (uomId: string) => string | null,
) => {
  const unit = units.find((row) => row.id === uomId)
  if (!unit) return []
  return units
    .filter((row) => linked.includes(row.id) && row.id !== unit.id && rootOf(row) === rootOf(unit))
    .map((row) => ({
      id: row.id,
      name: row.name,
      quantity: row.absoluteFactor / unit.absoluteFactor,
      active: row.active,
      barcode: barcodeOf(row.id),
    }))
    .sort((a, b) => a.quantity - b.quantity || a.name.localeCompare(b.name))
}

/** Units a product may still take as a packaging: active, in its unit's tree, not yet linked. */
const packagingChoicesOf = (units: UnitRow[], uomId: string | null, linked: string[], lang: Lang) => {
  const unit = units.find((row) => row.id === uomId)
  if (!unit) return []
  const format = (value: number | string) => formatNumber(lang, value, 3)
  return units
    .filter(
      (row) => row.active && row.id !== unit.id && !linked.includes(row.id) && rootOf(row) === rootOf(unit),
    )
    .map((row) => ({
      value: row.id,
      label: `${row.name} · ${format(row.absoluteFactor / unit.absoluteFactor)} ${unit.name}`,
    }))
    .sort((a, b) => a.label.localeCompare(b.label) || a.value.localeCompare(b.value))
}

export const productModalContextFunctions: Record<string, FnSpec> = {
  templateModalContext: defineFn({
    input: { id: 'id?', sourceId: 'id?', locale: 'text?' },
    effects: [
      ...readEffects,
      ...stockPositionEffects,
      'read:product.Template',
      'read:product.TemplateStateEvent',
      'read:product.BulkEdit',
      'read:product.BulkEditItem',
      'read:account.Tax',
      'read:user.User',
      'read:product.Import',
      'read:product.ImportItem',
      'read:product.Product',
      'read:product.ProductValue',
      'read:product.Category',
      'read:product.Tag',
      'read:product.TemplateTag',
      'read:product.TemplateCombo',
      'read:product.Combo',
      'read:product.Brand',
      'read:uom.Unit',
      'read:product.TemplateUom',
      'read:product.ProductUom',
      'read:product.TemplateAttributeLine',
      'read:product.TemplateAttributeValue',
      'read:product.AttributeValue',
      'read:product.Attribute',
      'read:product_media.Media',
      'read:product.Cost',
    ],
    handler: async (ctx, args) => {
      const can = await permissionCheck(ctx)
      // Stock is not a dependency of `product`, so its function may simply not be registered.
      // The sales tax is not on this page: accounting sets it.
      const hasStock = Boolean(ctx.manifest.functions['stock.configureProduct'])
      const permissions = {
        save: can('product.saveTemplate'),
        archive: can('product.archiveTemplate'),
        delete: can('product.deleteTemplates'),
        saveVariantSetup: can('product.saveVariantSetup'),
        configureAttributes: can('product.configureAttributes'),
        duplicate: can('product.duplicateTemplate'),
        saveVariant: can('product.saveVariant'),
        // Costs and margins are for whoever may read the company's costs.
        money: can('product.listVariantCosts'),
        createAttribute: can('product.saveAttributeDraft'),
        createAttributeValue: can('product.saveAttributeValue'),
        // The tag field creates a tag that is typed but missing for whoever may create one;
        // `product.createTag` checks the caller again when the picker posts it.
        createTag: can('product.createTag'),
        // An attribute is made or changed in its own modal over the page (P27): its save and the
        // read that opens it. Each function still checks the caller.
        manageAttributes: can('product.saveAttributeDraft') && can('product.attributeModalContext'),
        setCost: can('product.setCost'),
        setBarcode: can('product.setBarcode'),
        saveVariantStock: can('product.saveVariantStock'),
        saveRecord: can('product.saveRecord'),
        setProductUom: can('product.setProductUom'),
        // The unit picker searches the unit list, and offers to create a missing unit only to
        // whoever may create one; `uom.createUnit` checks the caller again when the dialog posts.
        listUoms: can('uom.listUnits'),
        createUom: can('uom.createUnit'),
        addPackaging: can('product.addTemplateUom'),
        removePackaging: can('product.removeTemplateUom'),
        packagingBarcodes: can('product.setPackagingBarcodes'),
        // Images are served by the product's own route, to whoever may read one there.
        viewImages: hasProductMedia(ctx) && can('product_media.getMediaAttachment'),
        // An image is two calls — the upload stores an attachment, then the gallery
        // links it — so the viewer needs both, and the gallery module composed at all.
        uploadImage:
          hasProductMedia(ctx) && can('storage.createAttachment') && can('product_media.attachMedia'),
        removeImage: hasProductMedia(ctx) && can('product_media.removeMedia'),
        reorderImage: hasProductMedia(ctx) && can('product_media.reorderMedia'),
        configureStock: hasStock && can('stock.configureProduct'),
      }
      const creating = !args.id
      // The modal answers a create form only to whoever may save one, and an
      // existing template only to whoever may read it — the same split the
      // catalogue route enforced.
      if (creating ? !permissions.save : !can('product.getTemplate')) return null
      if (args.sourceId && (!creating || !permissions.duplicate || !can('product.getTemplate'))) return null
      let record = creating
        ? newTemplateRecord()
        : (await ctx.db.select('product.Template', { id: args.id }))[0]
      if (!record) return null
      // A duplicate keeps the source's attribute lines and extras (P31); saving makes its
      // variants afresh, with new codes and no barcode or cost.
      let duplicateLines: Array<{
        attributeId: string
        values: Array<{ valueId: string; priceExtra: string }>
      }> = []
      let duplicateCount = 0
      if (args.sourceId) {
        const source = (await ctx.db.select('product.Template', { id: args.sourceId }))[0]
        if (!source) return null
        if (permissions.configureAttributes) {
          const lines = (await variantSetupOf(ctx, String(args.sourceId)))?.lines ?? []
          duplicateLines = lines.map((line) => ({
            attributeId: line.attributeId,
            values: line.values.map((value) => ({ valueId: value.valueId, priceExtra: value.priceExtra })),
          }))
          const makers = lines.filter((line) => line.createVariant !== 'no_variant' && line.values.length)
          duplicateCount = makers.length ? makers.reduce((count, line) => count * line.values.length, 1) : 0
        }
        record = {
          ...record,
          ...Object.fromEntries(
            [
              'type',
              'categoryId',
              'brandId',
              'uomId',
              'origin',
              'description',
              'listPrice',
              'compareAtPrice',
              'hsCode',
              'saleOk',
              'purchaseOk',
              'saleDelay',
              'saleWarning',
              'saleVariantMode',
              'isStorable',
              'tracking',
              ...shelfLifeFields,
            ].map((key) => [key, source[key]]),
          ),
          name: `${String(source.name)} (${args.locale === 'en' ? 'copy' : 'bản sao'})`,
        }
      }
      const bulkEdits =
        creating || !can('product.listBulkEdits')
          ? []
          : (await readBulkEdits(ctx, { templateId: args.id })).rows
      for (const row of bulkEdits) {
        if (['saleOk', 'purchaseOk', 'isStorable'].includes(String(row.field)))
          row.valueLabel =
            row.value === 'true'
              ? args.locale === 'en'
                ? 'Yes'
                : 'Có'
              : args.locale === 'en'
                ? 'No'
                : 'Không'
        row.actor = (await ctx.db.select('user.User', { id: row.actor }))[0]?.name ?? row.actor
        // A tax names this product's old and new tax, so the history reads like the receipt it is.
        if (['taxId', 'organisationTaxId'].includes(String(row.field))) {
          // No tax for organisations means its buyers pay the sales tax, as the product page says.
          const none =
            row.field === 'organisationTaxId'
              ? args.locale === 'en'
                ? 'Same as the sales tax'
                : 'Như thuế bán'
              : args.locale === 'en'
                ? 'No tax'
                : 'Không thuế'
          const name = async (id: unknown) =>
            id ? String((await ctx.db.select('account.Tax', { id }))[0]?.name ?? id) : none
          row.changeLabel = `${await name(row.before)} → ${await name(row.after)}`
        }
        // The view still needs the field itself to format a price; `field` becomes its label.
        row.fieldKey = row.field
        row.field = bulkFieldLabels[args.locale === 'en' ? 'en' : 'vi'][row.field as BulkField] ?? row.field
      }
      const imports =
        creating || !can('product.listImports')
          ? []
          : (await readProductImports(ctx, { templateId: args.id, limit: 20 })).rows.map((row) => ({
              id: String(row.id),
              name: String(row.name),
            }))
      const importHistoryHref =
        '/admin/product/imports?' +
        new URLSearchParams({
          templateId: String(args.id),
          lang: args.locale === 'en' ? 'en' : 'vi',
          ...(ctx.scope.company ? { company: ctx.scope.company } : {}),
        })
      const H = ctx.table('product.TemplateStateEvent')
      const events = creating
        ? []
        : await ctx.db.all(from(H).where(eq(H.templateId, args.id)).orderBy(desc(H.occurredAt)).limit(20))
      // Who archived or restored it, by name: the history names people, not ids.
      const actorIds = [...new Set(events.map((event) => event.actor).filter(Boolean))]
      const U = ctx.manifest.models['user.User'] && actorIds.length ? ctx.table('user.User') : null
      const actorNames = new Map(
        U
          ? (await ctx.db.all(from(U).where(inArray(U.id, actorIds)))).map((user) => [user.id, user.name])
          : [],
      )
      const lifecycle = events.map((event) => ({
        ...event,
        actorName: actorNames.get(event.actor) == null ? null : String(actorNames.get(event.actor)),
      }))
      const [categoryRows, unitRows, brandRows, tagRows, heldTags, comboRows, heldCombos] = await Promise.all(
        [
          ctx.db.select('product.Category'),
          ctx.db.select('uom.Unit'),
          ctx.db.select('product.Brand', { active: true }),
          ctx.db.select('product.Tag'),
          creating && !args.sourceId
            ? Promise.resolve([] as string[])
            : templateTagIds(ctx, String(args.sourceId ?? args.id)),
          ctx.db.select('product.Combo'),
          creating && !args.sourceId
            ? Promise.resolve([] as string[])
            : templateComboIds(ctx, String(args.sourceId ?? args.id)),
        ],
      )
      const products = creating ? [] : await ctx.db.select('product.Product', { templateId: args.id })
      const defaultVariant = products.find((product) => String(product.combinationKey ?? '') === '')
      // Archived combinations do not count: once every variant is archived the
      // default one sells again, and General shows its code and barcode.
      const sellingVariants = products.filter(
        (product) => String(product.combinationKey ?? '') !== '' && product.active !== false,
      )
      // Anyone who may not see images is shown none, rather than a broken picture for each.
      const seesImages = permissions.viewImages
      const setup = creating ? null : await variantSetupOf(ctx, String(args.id))
      const variantSetup =
        setup && !seesImages
          ? { ...setup, variants: setup.variants.map((variant) => ({ ...variant, images: [] })) }
          : setup
      const images = creating || !seesImages ? [] : await templateImagesOf(ctx, String(args.id))
      const lang: Lang = args.locale === 'en' ? 'en' : 'vi'
      const company = ctx.scope.company
      // Costs are per company; a read spans every readable company, so keep the active one's.
      const costs = new Map(
        permissions.money && company && products.length
          ? (await ctx.db.select('product.Cost'))
              .filter((row) => String(row.companyId) === company)
              .map((row) => [String(row.productId), decimalOrNull(row.standardPrice)])
          : [],
      )
      const units = unitRowsOf(unitRows)
      const uomId = record.uomId == null ? null : String(record.uomId)
      const linked = creating
        ? []
        : (await ctx.db.select('product.TemplateUom', { templateId: args.id })).map((row) =>
            String(row.uomId),
          )
      // A barcode in a packaging belongs to the active company, like costs.
      const unitBarcodes = new Map<string, Map<string, string>>()
      if (company && linked.length)
        for (const product of products)
          for (const row of await ctx.db.select('product.ProductUom', { productId: product.id }))
            if (String(row.companyId) === company && row.barcode)
              unitBarcodes.set(
                String(product.id),
                (unitBarcodes.get(String(product.id)) ?? new Map()).set(
                  String(row.uomId),
                  String(row.barcode),
                ),
              )
      const listPrice = Number(record.listPrice ?? 0)
      const valueNames = new Map(
        (variantSetup?.lines ?? []).flatMap((line) =>
          line.values.map((value) => [value.valueId, value.name] as const),
        ),
      )
      const lineOrder = (variantSetup?.lines ?? []).map((line) => line.attributeId)
      const position = new Map(
        (variantSetup?.lines ?? []).flatMap((line) =>
          line.values.map((value, index) => [value.valueId, index] as const),
        ),
      )
      // Selling variants first, then in the order of the attribute lines and their values (30 ml before 50 ml).
      const rank = (valueIds: Record<string, string>) =>
        lineOrder.map((attributeId) => position.get(valueIds[attributeId] ?? '') ?? Number.MAX_SAFE_INTEGER)
      const ordered = [...(variantSetup?.variants ?? [])].sort((a, b) => {
        if (a.active !== b.active) return a.active ? -1 : 1
        const [left, right] = [rank(a.valueIds), rank(b.valueIds)]
        const at = left.findIndex((value, index) => value !== right[index])
        return at === -1 ? a.id.localeCompare(b.id) : left[at]! - right[at]!
      })
      const variants = ordered.map((variant) => {
        const chosen = lineOrder
          .map((attributeId) => variant.valueIds[attributeId])
          .filter(Boolean) as string[]
        return {
          id: variant.id,
          label:
            chosen.map((valueId) => valueNames.get(valueId) ?? valueId).join(' / ') ||
            variant.defaultCode ||
            variant.id,
          defaultCode: variant.defaultCode,
          barcode: variant.barcode,
          weight: measureOf(variant.weight),
          volume: measureOf(variant.volume),
          active: variant.active,
          // What the variant sells for: its own price, else the template price.
          price: variant.listPrice ?? String(listPrice),
          basePrice: String(listPrice),
          listPriceOverride: variant.listPrice,
          hsCode: variant.hsCode,
          costPrice: permissions.money ? (costs.get(variant.id) ?? null) : null,
          image: variant.images[0]?.attachmentId ?? null,
          // The variant's own pictures, primary first, for its picture grid on the page.
          images: variant.images,
          packagingBarcodes: Object.fromEntries(unitBarcodes.get(variant.id) ?? []),
        }
      })
      const stockLocked =
        !creating && hasStock && (permissions.configureStock || permissions.setCost)
          ? await hasPhysicalStock(
              ctx,
              (await ctx.db.select('product.Product', { templateId: args.id })).map((product) =>
                String(product.id),
              ),
            )
          : false
      return {
        data: {
          record: {
            stockLocked,
            id: String(record.id ?? ''),
            revisionId: String(record.revisionId ?? 'initial'),
            name: String(record.name ?? ''),
            type: String(record.type ?? 'goods'),
            tagIds: heldTags,
            comboIds: heldCombos,
            categoryId: record.categoryId == null ? null : String(record.categoryId),
            brandId: record.brandId == null ? null : String(record.brandId),
            uomId: record.uomId == null ? null : String(record.uomId),
            origin: record.origin == null ? null : String(record.origin),
            description: record.description == null ? null : String(record.description),
            listPrice: String(record.listPrice ?? '0'),
            saleOk: record.saleOk !== false,
            saleVariantMode: record.type === 'combo' ? 'inline' : String(record.saleVariantMode ?? 'inline'),
            purchaseOk: record.purchaseOk !== false,
            saleDelay: record.saleDelay == null ? null : Number(record.saleDelay),
            saleWarning: record.saleWarning ?? null,
            defaultCode: defaultVariant?.defaultCode ? String(defaultVariant.defaultCode) : null,
            barcode: defaultVariant?.barcode ? String(defaultVariant.barcode) : null,
            active: record.active !== false,
            isStorable: hasStock ? record.isStorable === true : false,
            tracking: hasStock ? String(record.tracking ?? 'none') : 'none',
            ...Object.fromEntries(
              shelfLifeFields.map((field) => [field, hasStock ? (record[field] ?? null) : null]),
            ),
            compareAtPrice: decimalOrNull(record.compareAtPrice),
            hsCode: record.hsCode == null ? null : String(record.hsCode),
            weight: measureOf(defaultVariant?.weight),
            volume: measureOf(defaultVariant?.volume),
            costPrice:
              permissions.money && defaultVariant ? (costs.get(String(defaultVariant.id)) ?? null) : null,
            defaultVariantId: defaultVariant ? String(defaultVariant.id) : null,
            updatedAt:
              record.updatedAt instanceof Date
                ? record.updatedAt.toISOString()
                : record.updatedAt == null
                  ? null
                  : String(record.updatedAt),
          },
          images,
          lifecycle,
          bulkEdits,
          imports,
          importHistoryHref,
          hasVariants:
            sellingVariants.length > 0 ||
            (record.active === false &&
              products.some(
                (product) =>
                  Boolean(product.combinationKey) && !String(product.combinationKey).startsWith('archived:'),
              )),
          variantSetup,
          ...(args.sourceId ? { duplicateSourceId: String(args.sourceId) } : {}),
          ...(duplicateLines.length ? { duplicateLines, duplicateCount } : {}),
          types: [...PRODUCT_TYPES],
          combos: options(
            comboRows.filter(
              (row) => row.active !== false || (!creating && heldCombos.includes(String(row.id))),
            ),
          ),
          categories: categoryOptions(categoryRows),
          tags: options(tagRows.filter((tag) => tag.active !== false || heldTags.includes(String(tag.id)))),
          uoms: unitChoices(units, uomId, lang),
          // The unit's own name, which quantities on the page are counted in.
          uomName: units.find((unit) => unit.id === uomId)?.name ?? null,
          packagings: creating
            ? []
            : packagingsOf(units, uomId, linked, (unit) =>
                defaultVariant ? (unitBarcodes.get(String(defaultVariant.id))?.get(unit) ?? null) : null,
              ),
          packagingChoices: creating ? [] : packagingChoicesOf(units, uomId, linked, lang),
          variants,
          brands: options(brandRows),
          stockEnabled: hasStock,
          permissions,
          lang,
          ...(creating
            ? { extensionTabs: [], collaboration: [], mediaExtension: [] }
            : templateContextPresentation().extras(ctx, lang, can)),
        },
        messages: templateContextPresentation().messages(ctx, lang),
      }
    },
  }),
}
