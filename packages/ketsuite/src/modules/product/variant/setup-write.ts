// Writing a checked setup: attribute lines and values first, then the variants, in the caller's transaction.
import { deleteFrom, eq } from '@ketvietlab/ketjs'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { deleteUnusedVariant } from './lifecycle.ts'
import { claimBarcode, releaseBarcodeClaims } from '../identity/barcodes.ts'
import { claimProductCodeRevision } from '../identity/codes.ts'
import type { LineInput } from './setup-input.ts'
import type { ResolvedVariant } from './setup-check.ts'
import { templateValueIdFor } from './setup-shared.ts'

export type VariantSetupWriteInput = {
  ctx: Ctx
  templateId: string
  template: Row
  baseCode: string | null
  lines: LineInput[]
  variantLines: LineInput[]
  resolved: ResolvedVariant[]
  productRows: Row[]
  existing: Map<string, Row>
  lineIdOf: (attributeId: string) => string
  preserve: (row: Row) => boolean | undefined
  replacing: string[]
  codePatches: Row[]
  barcodeChanged: (variant: ResolvedVariant) => boolean
  barcodeOwners: Array<{ kind: 'variant'; id: string }>
  barcodeReplacing: Set<string>
}

export const writeVariantSetup = async (input: VariantSetupWriteInput) => {
  const {
    ctx,
    templateId,
    template,
    baseCode,
    lines,
    variantLines,
    resolved,
    productRows,
    existing,
    lineIdOf,
    preserve,
    replacing,
    codePatches,
    barcodeChanged,
    barcodeOwners,
    barcodeReplacing,
  } = input
  let created = 0
  let archived = 0
  let deleted = 0
  const tx = ctx
  const Line = tx.table('product.TemplateAttributeLine')
  const TemplateValue = tx.table('product.TemplateAttributeValue')
  const ProductValue = tx.table('product.ProductValue')
  await claimProductCodeRevision(tx, template)
  if (template.variantCodeBase !== baseCode && baseCode && variantLines.length)
    await tx.db.update('product.Template', { id: templateId }, { variantCodeBase: baseCode })
  await releaseBarcodeClaims(tx, barcodeOwners)
  for (const owner of barcodeOwners)
    await tx.db.update('product.Product', { id: owner.id }, { barcode: null })
  // Release changing keys together so an atomic SKU-code swap can succeed.
  for (const id of [...replacing].sort()) await tx.db.update('product.Product', { id }, { codeKey: null })

  // Lines and their values: drop what left, add what came, keep price extras current.
  const currentLines = await tx.db.select('product.TemplateAttributeLine', { templateId })
  const wantedAttributes = new Set(lines.map((line) => line.attributeId))
  for (const line of currentLines) {
    const templateValueRows = await tx.db.select('product.TemplateAttributeValue', { lineId: line.id })
    const leaving = !wantedAttributes.has(String(line.attributeId))
    // Matched by value: a company copy of the catalogue gives value rows opaque ids.
    const wanted = new Set(
      (lines.find((entry) => entry.attributeId === String(line.attributeId))?.values ?? []).map(
        (value) => value.valueId,
      ),
    )
    for (const row of templateValueRows)
      if (leaving || !wanted.has(String(row.valueId))) {
        await tx.db.del(deleteFrom(ProductValue).where(eq(ProductValue.templateAttributeValueId, row.id)))
        await tx.db.del(deleteFrom(TemplateValue).where(eq(TemplateValue.id, row.id)))
      }
    if (leaving) await tx.db.del(deleteFrom(Line).where(eq(Line.id, line.id)))
  }
  const templateValueIds = new Map<string, string>()
  for (const line of lines) {
    const held = currentLines.find((row) => String(row.attributeId) === line.attributeId)
    const lineId = held ? String(held.id) : lineIdOf(line.attributeId)
    if (!held)
      await tx.db.insert('product.TemplateAttributeLine', {
        id: lineId,
        templateId,
        attributeId: line.attributeId,
      })
    for (const value of line.values) {
      const row = (
        await tx.db.select('product.TemplateAttributeValue', { lineId, valueId: value.valueId })
      )[0]
      const id = row ? String(row.id) : templateValueIdFor(lineId, value.valueId)
      templateValueIds.set(value.valueId, id)
      if (row) await tx.db.update('product.TemplateAttributeValue', { id }, { priceExtra: value.priceExtra })
      else
        await tx.db.insert('product.TemplateAttributeValue', {
          id,
          lineId,
          valueId: value.valueId,
          priceExtra: value.priceExtra,
        })
    }
  }

  // Variants. Keys move in two passes — every row being written first parks on
  // a placeholder — so swapping the combinations of two rows never trips the
  // unique index halfway through.
  const submitted = new Set(resolved.flatMap((variant) => (variant.id ? [variant.id] : [])))
  const claimed = new Set(resolved.map((variant) => variant.key))
  for (const row of productRows) {
    const id = String(row.id)
    if (String(row.combinationKey ?? '') === '' || submitted.has(id) || preserve(row)) continue
    if (await deleteUnusedVariant(tx, id)) {
      deleted++
      continue
    }
    // Left the setup: archived, and moved off any key a submitted row now needs.
    const patch: Row = {}
    if (row.active !== false) {
      patch.active = false
      archived++
    }
    if (claimed.has(String(row.combinationKey))) patch.combinationKey = `archived:${id}`
    if (Object.keys(patch).length) await tx.db.update('product.Product', { id }, patch)
  }
  for (const variant of resolved)
    if (variant.id && String(existing.get(variant.id)?.combinationKey) !== variant.key)
      await tx.db.update('product.Product', { id: variant.id }, { combinationKey: `pending:${variant.id}` })

  for (const [index, variant] of resolved.entries()) {
    const fields = {
      ...codePatches[index],
      ...(barcodeChanged(variant) && variant.id
        ? await claimBarcode(
            tx,
            { kind: 'variant', id: variant.id },
            existing.get(variant.id),
            variant.barcode,
            { field: `variants.${index}.barcode`, replacing: barcodeReplacing },
          )
        : {}),
      weight: variant.weight,
      volume: variant.volume,
      listPriceOverride: variant.listPrice,
      hsCode: variant.hsCode,
      combinationKey: variant.key,
      active: variant.active,
    }
    let id = variant.id
    if (id) {
      if (existing.get(id)?.active !== false && !variant.active) archived++
      await tx.db.update('product.Product', { id }, fields)
    } else {
      const base = `${templateId}:${variant.key}`
      id = base
      for (let n = 2; (await tx.db.select('product.Product', { id }))[0]; n++) id = `${base}:${n}`
      const barcodePatch = await claimBarcode(tx, { kind: 'variant', id }, null, variant.barcode, {
        field: `variants.${index}.barcode`,
        replacing: barcodeReplacing,
      })
      await tx.db.insert('product.Product', { id, templateId, ...fields, ...barcodePatch })
      created++
    }
    await tx.db.del(deleteFrom(ProductValue).where(eq(ProductValue.productId, id)))
    if (variant.key.startsWith('archived:')) continue
    for (const valueId of Object.values(variant.valueIds)) {
      const templateAttributeValueId = templateValueIds.get(valueId)
      if (
        !templateAttributeValueId ||
        !variantLines.some((line) => line.values.some((v) => v.valueId === valueId))
      )
        continue
      await tx.db.insert('product.ProductValue', {
        id: `${id}:${templateAttributeValueId}`,
        productId: id,
        templateAttributeValueId,
      })
    }
  }

  // The no-combination variant sells only while nothing else does.
  const selling = resolved.some((variant) => variant.active)
  const defaultVariant = productRows.find((row) => String(row.combinationKey ?? '') === '')
  if (defaultVariant && !submitted.has(String(defaultVariant.id)))
    await tx.db.update('product.Product', { id: defaultVariant.id }, { active: !selling })
  else if (!selling)
    await tx.db.insert('product.Product', {
      id: `${templateId}:default`,
      templateId,
      defaultCode: null,
      barcode: null,
      weight: '0',
      volume: '0',
      combinationKey: '',
      active: true,
    })
  return { created, archived, deleted }
}
