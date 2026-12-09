// T-35: each variant's own fields are edited on its line of the product page and written by the
// page's one save (`product.saveRecord`, input `variants`), in its transaction and under its
// revision. The writes are the ones the variant's own functions make: the variant setup for its
// reference, barcode, HS code, measures and whether it sells; the cost for its cost; the
// packaging barcodes for its barcode in each packaging. Each group is opened by the function that
// edits it alone, so a role is refused here exactly where it would be refused by that function.

import type { Ctx, Row } from '@ketvietlab/ketjs'
import { compareDecimals } from '../../account/money.ts'
import { barcodeFailure } from '../identity/barcodes.ts'
import { productCodeFailure, productCodeOf, ProductCodeRefused } from '../identity/codes.ts'
import { barcodeOf, companyKey } from '../functions/shared.ts'
import { setPackagingBarcodesHandler } from '../packaging/functions.ts'
import { hsCodeDigits } from '../identity/hs-code.ts'
import { saveProductCost } from '../record/save-cost.ts'
import { applyVariantSetup } from './setup.ts'
import { variantSetupOf } from './setup-read.ts'
import { VariantPolicyRefused } from './policy.ts'

/** One variant's changes as the page sends them: only the fields it may edit are named. */
export type VariantPatch = {
  id: string
  defaultCode?: string | null
  barcode?: string | null
  hsCode?: string | null
  weight?: string | null
  volume?: string | null
  active?: boolean
  costPrice?: string | null
  /** The variant's barcode in each packaging, by unit id; empty drops that packaging's barcode. */
  packagingBarcodes?: Record<string, string | null>
}

/** The fields the variant setup writes, split by the group that opens them. */
const SETUP_GENERAL = ['defaultCode', 'weight', 'volume', 'active'] as const
const SETUP_STOCK = ['barcode', 'hsCode'] as const

type Refusal = { ok: false; errors: Array<Record<string, unknown>> }
const refusal = (field: string, code: string, message?: string): Refusal => ({
  ok: false,
  errors: [{ field, code, ...(message ? { message } : {}) }],
})

const measureOf = (value: unknown): number => {
  const raw = value == null ? '' : String(value).trim()
  return raw === '' ? 0 : Number(raw)
}

/** Read `variants` as sent; anything else than a list of objects with an id is refused. */
export function variantPatchesOf(raw: unknown): VariantPatch[] | Refusal {
  if (!Array.isArray(raw)) return refusal('variants', 'product.error.variant.patch')
  const seen = new Set<string>()
  const patches: VariantPatch[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry))
      return refusal('variants', 'product.error.variant.patch')
    const row = entry as Record<string, unknown>
    const id = typeof row.id === 'string' ? row.id : ''
    if (!id || seen.has(id)) return refusal('variants', 'product.error.variant.patch')
    seen.add(id)
    const packaging = row.packagingBarcodes
    if (packaging !== undefined && (!packaging || typeof packaging !== 'object' || Array.isArray(packaging)))
      return refusal(`variants.${id}`, 'product.error.variant.patch')
    patches.push(row as VariantPatch)
  }
  return patches
}

/**
 * Which groups the patches change, against the variants as stored, each with the function that
 * opens it: the caller refuses the whole save before writing when one is not held.
 */
export async function variantPatchGroups(
  ctx: Ctx,
  patches: readonly VariantPatch[],
  products: readonly Row[],
): Promise<{ groups: Array<{ fnKey: string; fields: string[] }> } | Refusal> {
  const byId = new Map(products.map((row) => [String(row.id), row]))
  const general = new Set<string>()
  const stock = new Set<string>()
  let cost = false
  let packaging = false
  const company = ctx.scope.company
  for (const patch of patches) {
    const held = byId.get(patch.id)
    if (!held) return refusal(`variants.${patch.id}`, 'product.error.variant.gone')
    if (
      Object.hasOwn(patch, 'defaultCode') &&
      productCodeOf(patch.defaultCode) !== productCodeOf(held.defaultCode)
    )
      general.add('defaultCode')
    for (const field of ['weight', 'volume'] as const)
      if (Object.hasOwn(patch, field) && measureOf(patch[field]) !== measureOf(held[field]))
        general.add(field)
    if (Object.hasOwn(patch, 'active') && Boolean(patch.active) !== (held.active !== false))
      general.add('active')
    if (Object.hasOwn(patch, 'barcode') && barcodeOf(patch.barcode) !== barcodeOf(held.barcode))
      stock.add('barcode')
    if (
      Object.hasOwn(patch, 'hsCode') &&
      (hsCodeDigits(patch.hsCode) ?? null) !== (hsCodeDigits(held.hsCode) ?? null)
    )
      stock.add('hsCode')
    if (Object.hasOwn(patch, 'costPrice')) {
      if (!company)
        return refusal('company', 'product.error.variant.company', 'cần chọn company để ghi giá vốn')
      const saved = (await ctx.db.select('product.Cost', { id: companyKey(company, patch.id) }))[0]
      const value = patch.costPrice == null || String(patch.costPrice).trim() === '' ? null : patch.costPrice
      if (value === null || saved?.standardPrice == null || compareDecimals(value, saved.standardPrice) !== 0)
        cost = true
    }
    if (patch.packagingBarcodes) {
      if (!company)
        return refusal('company', 'product.error.variant.company', 'cần chọn company để ghi đơn vị')
      const rows = (await ctx.db.select('product.ProductUom', { productId: patch.id })).filter(
        (row) => String(row.companyId) === company,
      )
      const saved = new Map(rows.map((row) => [String(row.uomId), barcodeOf(row.barcode)]))
      if (
        Object.entries(patch.packagingBarcodes).some(
          ([uomId, barcode]) => barcodeOf(barcode) !== (saved.get(uomId) ?? null),
        )
      )
        packaging = true
    }
  }
  const groups: Array<{ fnKey: string; fields: string[] }> = []
  if (general.size) groups.push({ fnKey: 'product.saveVariantSetup', fields: [...general] })
  if (stock.size) groups.push({ fnKey: 'product.setBarcode', fields: [...stock] })
  // The cost is shown only to who may see costs, and written by who may set them (P28).
  if (cost)
    groups.push(
      { fnKey: 'product.setCost', fields: ['costPrice'] },
      { fnKey: 'product.listVariantCosts', fields: ['costPrice'] },
    )
  if (packaging) groups.push({ fnKey: 'product.setPackagingBarcodes', fields: ['packagingBarcodes'] })
  return { groups }
}

/** A setup refusal names variants by their position in the setup; the page names them by id. */
const byVariantId = (errors: unknown, ids: readonly string[]): Array<Record<string, unknown>> =>
  ((errors as Array<Record<string, unknown>> | undefined) ?? []).map((issue) => {
    const match = /^variants\.(\d+)(\..+)?$/u.exec(String(issue.field ?? ''))
    const id = match ? ids[Number(match[1])] : undefined
    return id ? { ...issue, field: `variants.${id}${match![2] ?? ''}` } : issue
  })

/**
 * Write the patches inside the save's transaction, after its attribute lines: the setup is read
 * again here, so a variant the same save created, kept or archived is written as it now stands.
 * Returns a refusal for the caller to roll back with, or null.
 */
export async function writeVariantPatches(
  tx: Ctx,
  templateId: string,
  patches: readonly VariantPatch[],
): Promise<Row | null> {
  if (!patches.length) return null
  const setupFields = [...SETUP_GENERAL, ...SETUP_STOCK]
  const touching = patches.filter((patch) => setupFields.some((field) => Object.hasOwn(patch, field)))
  if (touching.length) {
    const setup = await variantSetupOf(tx, templateId)
    if (!setup) return refusal('templateId', 'not_found')
    const byId = new Map(touching.map((patch) => [patch.id, patch]))
    const known = new Set(setup.variants.map((variant) => variant.id))
    const gone = touching.find((patch) => !known.has(patch.id))
    // A variant the attribute change of this same save retired from the setup cannot be edited too.
    if (gone) return refusal(`variants.${gone.id}`, 'product.error.variant.gone')
    const ids = setup.variants.map((variant) => variant.id)
    const lines = setup.lines.map((line) => ({
      attributeId: line.attributeId,
      values: line.values.map((value) => ({ valueId: value.valueId, priceExtra: value.priceExtra })),
    }))
    // Only the fields a patch names are sent; the setup keeps every other value as stored.
    const variants = setup.variants.map((variant) => {
      const patch = byId.get(variant.id)
      const change = patch
        ? Object.fromEntries(
            setupFields.filter((field) => Object.hasOwn(patch, field)).map((f) => [f, patch[f]]),
          )
        : {}
      return { id: variant.id, valueIds: variant.valueIds, active: variant.active, ...change }
    })
    try {
      const applied = await applyVariantSetup(tx, templateId, lines, variants)
      if (!applied.ok) return { ok: false, errors: byVariantId(applied.errors, ids) }
    } catch (error) {
      if (error instanceof VariantPolicyRefused || error instanceof ProductCodeRefused)
        return { ...error.result, errors: byVariantId(error.result.errors, ids) }
      const refused = productCodeFailure(error, 'variants') ?? barcodeFailure(error, 'variants')
      if (refused) return refused
      throw error
    }
  }
  for (const patch of patches) {
    if (!Object.hasOwn(patch, 'costPrice')) continue
    const saved = (await tx.db.select('product.Cost', { id: companyKey(tx.scope.company!, patch.id) }))[0]
    const value = patch.costPrice == null || String(patch.costPrice).trim() === '' ? null : patch.costPrice
    if (value !== null && saved?.standardPrice != null && compareDecimals(value, saved.standardPrice) === 0)
      continue
    const costed = (await saveProductCost(
      tx,
      { productId: patch.id, standardPrice: value },
      { inTransaction: true },
    )) as Row
    if (!costed.ok)
      return {
        ...costed,
        errors: ((costed.errors as Array<Record<string, unknown>>) ?? []).map((issue) => ({
          ...issue,
          field: `variants.${patch.id}.costPrice`,
        })),
      }
  }
  for (const patch of patches) {
    if (!patch.packagingBarcodes) continue
    const entries = Object.entries(patch.packagingBarcodes).map(([uomId, barcode]) => ({ uomId, barcode }))
    const written = (await setPackagingBarcodesHandler(
      tx,
      { productId: patch.id, barcodes: entries },
      { inTransaction: true },
    )) as Row
    if (!written.ok)
      return {
        ...written,
        errors: ((written.errors as Array<Record<string, unknown>>) ?? []).map((issue) => {
          const match = /^barcodes\.(\d+)\./u.exec(String(issue.field ?? ''))
          const entry = match ? entries[Number(match[1])] : undefined
          return entry ? { ...issue, field: `variants.${patch.id}.packaging.${entry.uomId}` } : issue
        }),
      }
  }
  return null
}
