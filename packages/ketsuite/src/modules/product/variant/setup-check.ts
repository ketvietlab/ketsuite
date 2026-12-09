// Checking a submitted setup against the template's stored rows, before anything is written.
//
// `checkVariantSetup` resolves each submitted variant to its combination key and collects every
// refusal; `prepareVariantSetupWrites` then runs the guards that read stock and code claims and
// computes the code and barcode patches the write step applies. Neither writes a row of the setup.
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { VariantPolicyRefused } from './policy.ts'
import { assertVariantCanRetire, nextVariantCode } from './lifecycle.ts'
import { barcodeOf, requireFieldGroup } from '../functions/shared.ts'
import { barcodeKey, barcodeOwnerKey } from '../identity/barcodes.ts'
import { hsCodeValid } from '../identity/hs-code.ts'
import { ProductCodeRefused, productCodeOf, productCodePatch } from '../identity/codes.ts'
import type { LineInput, VariantInput } from './setup-input.ts'
import { type Issue, decimalText, isDecimal, text } from './setup-shared.ts'

export type ResolvedVariant = VariantInput & { key: string }

export type VariantSetupCheckInput = {
  ctx: Ctx
  templateId: string
  template: Row
  lines: LineInput[]
  variants: VariantInput[]
  productRows: Row[]
  attributes: Map<string, Row>
  values: Map<string, Row>
  heldLineIds: Map<string, string>
  lineIdOf: (attributeId: string) => string
}

/** Resolve the submitted variants against the template; refusals come back as `errors`, nothing is written. */
export const checkVariantSetup = async (input: VariantSetupCheckInput) => {
  const {
    ctx,
    templateId,
    template,
    lines,
    variants,
    productRows,
    attributes,
    values,
    heldLineIds,
    lineIdOf,
  } = input
  const errors: Issue[] = []
  const original = productRows.find((row) => String(row.combinationKey ?? '') === '')
  const baseOwner =
    original ?? productRows.find((row) => productCodeOf(row.defaultCode) === template.variantCodeBase)
  const editedBase = variants.find((variant) => variant.id === baseOwner?.id && variant.codeSpecified)
  const baseCode = productCodeOf(editedBase?.defaultCode ?? original?.defaultCode ?? template.variantCodeBase)
  // The initial SKU already owns its stock, lots, codes and history. Give it the
  // first combination rather than creating a new identity for the same product.
  if (
    original?.active !== false &&
    original &&
    variants[0]?.id == null &&
    variants[0]?.active &&
    productRows.filter((row) => row.active !== false).length === 1
  ) {
    variants[0] = {
      ...variants[0],
      id: String(original.id),
    }
  }
  const heldValues = await ctx.db.select('product.TemplateAttributeValue')
  for (const line of lines)
    for (const entry of line.values)
      if (!entry.priceSpecified) {
        const held = heldValues.find(
          (row) => row.lineId === heldLineIds.get(line.attributeId) && row.valueId === entry.valueId,
        )
        entry.priceExtra = decimalText(held?.priceExtra ?? values.get(entry.valueId)?.defaultPriceExtra)
      }

  // ── Attribute lines ──
  const seenAttributes = new Set<string>()
  lines.forEach((line, index) => {
    const attribute = attributes.get(line.attributeId)
    if (!attribute) {
      errors.push({
        field: `lines.${index}.attributeId`,
        code: 'not_found',
        message: 'thuộc tính không tồn tại',
      })
      return
    }
    if (attribute.active === false && !heldLineIds.has(line.attributeId))
      errors.push({ field: `lines.${index}.attributeId`, code: 'product.error.attribute.inactive' })
    if (seenAttributes.has(line.attributeId))
      errors.push({
        field: `lines.${index}.attributeId`,
        code: 'duplicate',
        message: 'thuộc tính bị lặp',
      })
    seenAttributes.add(line.attributeId)
    const seenValues = new Set<string>()
    line.values.forEach((entry, position) => {
      const value = values.get(entry.valueId)
      if (!value || String(value.attributeId) !== line.attributeId)
        errors.push({
          field: `lines.${index}.values.${position}`,
          code: 'not_in_attribute',
          message: 'giá trị không thuộc thuộc tính này',
        })
      if (seenValues.has(entry.valueId))
        errors.push({
          field: `lines.${index}.values.${position}`,
          code: 'duplicate',
          message: 'giá trị bị lặp',
        })
      seenValues.add(entry.valueId)
      if (!isDecimal(entry.priceExtra))
        errors.push({
          field: `lines.${index}.values.${position}.priceExtra`,
          code: 'invalid_decimal',
          message: 'giá cộng thêm phải là số',
        })
    })
  })

  // The combination key is spelled in `generateVariants`' own order — attribute
  // sequence, then line id — so generating afterwards finds these rows instead
  // of creating the same combinations a second time.
  const variantLines = lines
    .filter((line) => {
      const attribute = attributes.get(line.attributeId)
      return attribute && attribute.createVariant !== 'no_variant' && line.values.length > 0
    })
    .sort((a, b) => {
      const aa = attributes.get(a.attributeId)
      const bb = attributes.get(b.attributeId)
      return (
        Number(aa?.sequence ?? 10) - Number(bb?.sequence ?? 10) ||
        lineIdOf(a.attributeId).localeCompare(lineIdOf(b.attributeId))
      )
    })

  // Removing all creating attributes keeps one existing SKU as the plain product.
  if (!variantLines.length && !variants.length) {
    const plain =
      original ??
      productRows.find((row) => row.id === `${templateId}:default`) ??
      productRows.find((row) => row.active !== false)
    if (plain)
      variants.push({
        id: String(plain.id),
        valueIds: {},
        codeSpecified: false,
        barcodeSpecified: false,
        weightSpecified: false,
        volumeSpecified: false,
        listPriceSpecified: false,
        hsCodeSpecified: false,
        defaultCode: productCodeOf(plain.defaultCode),
        barcode: text(plain.barcode),
        weight: decimalText(plain.weight),
        volume: decimalText(plain.volume),
        listPrice: text(plain.listPriceOverride),
        hsCode: text(plain.hsCode),
        active: true,
      })
  }
  const takenCodes = new Set(
    (await ctx.db.select('product.Product')).flatMap((row) => {
      const code = productCodeOf(row.defaultCode)
      return code ? [code.toUpperCase()] : []
    }),
  )
  for (const variant of variants) {
    if (variant.defaultCode) takenCodes.add(variant.defaultCode.toUpperCase())
  }
  for (const variant of variants)
    if (!variant.id && !variant.defaultCode) variant.defaultCode = nextVariantCode(baseCode, takenCodes)

  // ── Variants ──
  const existing = new Map(productRows.map((row) => [String(row.id), row]))
  const keys = new Map<string, number>()
  const barcodes = new Map<string, number>()
  const resolved = variants.map((variant, index) => {
    if (variant.id && !variant.codeSpecified)
      variant.defaultCode = text(existing.get(variant.id)?.defaultCode)
    if (variant.id && !variant.barcodeSpecified) variant.barcode = text(existing.get(variant.id)?.barcode)
    if (variant.id && !variant.weightSpecified) variant.weight = decimalText(existing.get(variant.id)?.weight)
    if (variant.id && !variant.volumeSpecified) variant.volume = decimalText(existing.get(variant.id)?.volume)
    if (variant.id && !variant.listPriceSpecified)
      variant.listPrice = text(existing.get(variant.id)?.listPriceOverride)
    if (variant.id && !variant.hsCodeSpecified) variant.hsCode = text(existing.get(variant.id)?.hsCode)
    if (variant.id && !existing.has(variant.id))
      errors.push({
        field: `variants.${index}.id`,
        code: 'not_found',
        message: 'biến thể không thuộc sản phẩm này',
      })
    const combination: string[] = []
    for (const line of variantLines) {
      const chosen = variant.valueIds[line.attributeId] ?? ''
      if (!line.values.some((value) => value.valueId === chosen)) {
        if (variant.active)
          errors.push({
            field: `variants.${index}.valueIds.${line.attributeId}`,
            code: 'required',
            message: 'chưa chọn giá trị',
          })
        continue
      }
      combination.push(chosen)
    }
    const key = combination.length === variantLines.length ? combination.join(',') : ''
    if (
      variant.active &&
      variantLines.length === 0 &&
      !(variants.length === 1 && variant.id && existing.has(variant.id))
    )
      errors.push({
        field: `variants.${index}`,
        code: 'no_attributes',
        message: 'chưa có thuộc tính tạo biến thể',
      })
    if (key) {
      const other = keys.get(key)
      if (other !== undefined) {
        errors.push({
          field: `variants.${index}.combination`,
          code: 'duplicate_combination',
          message: 'tổ hợp trùng',
          params: { row: other },
        })
        errors.push({
          field: `variants.${other}.combination`,
          code: 'duplicate_combination',
          message: 'tổ hợp trùng',
          params: { row: index },
        })
      } else keys.set(key, index)
    }
    if (!isDecimal(variant.weight))
      errors.push({ field: `variants.${index}.weight`, code: 'product.error.template.measure' })
    if (!isDecimal(variant.volume))
      errors.push({ field: `variants.${index}.volume`, code: 'product.error.template.measure' })
    if (variant.listPrice !== null && (!isDecimal(variant.listPrice) || variant.listPrice.startsWith('-')))
      errors.push({ field: `variants.${index}.listPrice`, code: 'product.error.variant.listPrice' })
    if (variant.hsCode !== null && !hsCodeValid(variant.hsCode))
      errors.push({ field: `variants.${index}.hsCode`, code: 'product.error.variant.hsCode' })
    if (variant.barcode) {
      const other = barcodes.get(barcodeKey(variant.barcode)!)
      if (other !== undefined)
        errors.push({ field: `variants.${index}.barcode`, code: 'product.error.variant.barcodeRepeated' })
      else barcodes.set(barcodeKey(variant.barcode)!, index)
    }
    return { ...variant, key }
  })
  // An inactive row the editor could not resolve to a full combination keeps the
  // key it already had — archiving a variant must not need its values re-picked.
  for (const [index, variant] of resolved.entries())
    if (!variant.key && !variant.active && variant.id) {
      const previous = existing.get(variant.id)
      const key = String(previous?.combinationKey ?? '')
      resolved[index] = { ...variant, key: key && !keys.has(key) ? key : `archived:${variant.id}` }
    }

  // Barcodes and HS codes are stock fields (P17/P28): changing any of them needs stock setup.
  const stockFields = [
    ...(resolved.some(
      (variant) =>
        barcodeOf(variant.barcode) !== barcodeOf(variant.id ? existing.get(variant.id)?.barcode : null),
    )
      ? ['barcode']
      : []),
    ...(resolved.some(
      (variant) => variant.hsCode !== text(variant.id ? existing.get(variant.id)?.hsCode : null),
    )
      ? ['hsCode']
      : []),
  ]
  if (stockFields.length) await requireFieldGroup(ctx, 'stock', stockFields)
  if (errors.length) return { ok: false as const, errors }

  return { ok: true as const, resolved, variantLines, existing, baseCode }
}

export type VariantSetupPlanInput = {
  ctx: Ctx
  template: Row
  productRows: Row[]
  resolved: ResolvedVariant[]
  existing: Map<string, Row>
  preserveManual: boolean | undefined
}

/** Refuse a setup that would strand stock, a code or a barcode, and compute the patches the write applies. */
export const prepareVariantSetupWrites = async (input: VariantSetupPlanInput) => {
  const { ctx, template, productRows, resolved, existing } = input
  const options = { preserveManual: input.preserveManual }
  const submittedActive = new Set(
    resolved.filter((variant) => variant.active && variant.id).map((variant) => variant.id),
  )
  const submittedIds = new Set(resolved.flatMap((variant) => (variant.id ? [variant.id] : [])))
  const preserve = (row: Row) =>
    options.preserveManual && /^(manual|archived|pending):/.test(String(row.combinationKey))
  if (
    !resolved.some((variant) => variant.active) &&
    !productRows.some((row) => preserve(row) && row.active !== false)
  )
    throw new VariantPolicyRefused({
      ok: false,
      errors: [
        {
          field: 'variants',
          code: 'product.error.variant.lastActive',
          params: { product: String(template.name) },
        },
      ],
    })
  const retiring = productRows.filter(
    (row) =>
      !preserve(row) &&
      !submittedActive.has(String(row.id)) &&
      (row.active !== false || !submittedIds.has(String(row.id))) &&
      (String(row.combinationKey ?? '') !== '' ||
        submittedIds.has(String(row.id)) ||
        resolved.some((variant) => variant.active)),
  )
  for (const row of retiring) await assertVariantCanRetire(ctx, template, row)

  const codeChanged = (variant: (typeof resolved)[number]) =>
    !variant.id || productCodeOf(variant.defaultCode) !== productCodeOf(existing.get(variant.id)?.defaultCode)
  const replacing = resolved.filter(codeChanged).flatMap((variant) => (variant.id ? [variant.id] : []))
  const codePatches: Row[] = []
  for (const [index, variant] of resolved.entries()) {
    const field = `variants.${index}.defaultCode`
    const key = productCodeOf(variant.defaultCode)?.toUpperCase()
    if (
      key &&
      codeChanged(variant) &&
      resolved.some((other, i) => i !== index && productCodeOf(other.defaultCode)?.toUpperCase() === key)
    )
      throw new ProductCodeRefused(field, 'codeTaken')
    codePatches.push(
      codeChanged(variant)
        ? await productCodePatch(ctx, variant.id ? existing.get(variant.id) : null, variant.defaultCode, {
            field,
            replacing,
          })
        : {},
    )
  }

  const barcodeChanged = (variant: (typeof resolved)[number]) =>
    !variant.id || barcodeOf(variant.barcode) !== barcodeOf(existing.get(variant.id)?.barcode)
  const barcodeOwners = resolved
    .filter(barcodeChanged)
    .flatMap((variant) => (variant.id ? [{ kind: 'variant' as const, id: variant.id }] : []))
  const barcodeReplacing = new Set(barcodeOwners.map(barcodeOwnerKey))
  return { preserve, replacing, codePatches, barcodeChanged, barcodeOwners, barcodeReplacing }
}
