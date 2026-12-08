// A template's attributes and variants, read and saved as one editable setup.
//
// The record modal's "Attributes & variants" tab edits both halves together — the
// attribute lines with their values and price extras above, the variant rows below
// — and saves them with one button. Saving them through the per-line and
// per-variant functions would leave a half-written template whenever the third of
// five calls was refused, so `saveVariantSetup` validates the whole payload first
// and writes it in one transaction.
//
// A variant is never deleted here. It may already sit on an order line in a module
// this one cannot see, so a variant that leaves the setup is archived, the same
// way `generateVariants` retires a combination that no longer exists.
//
// This file orders the steps: `setup-read` shows the stored setup, `setup-input` parses the
// payload, `setup-check` refuses a bad one and `setup-write` stores a good one.

import { defineFn } from '@ketvietlab/ketjs'
import type { Ctx, FnSpec, Row } from '@ketvietlab/ketjs'
import { AUTHORIZATION_READ_EFFECTS } from '../../user/authorization.ts'
import { comboRefusal } from '../combo/policy.ts'
import { lockAttributes } from '../attribute/policy.ts'
import { BARCODE_EFFECTS, barcodeFailure } from '../identity/barcodes.ts'
import { productCodeFailure } from '../identity/codes.ts'
import { VARIANT_LIMIT, variantLimitRefusal, VariantPolicyRefused } from './policy.ts'
import { lockVariantTemplate, variantRetirementEffects } from './lifecycle.ts'
import { readLines, readVariants } from './setup-input.ts'
import { type Issue, lineIdFor } from './setup-shared.ts'
import { checkVariantSetup, prepareVariantSetupWrites } from './setup-check.ts'
import { variantSetupOf } from './setup-read.ts'
import { writeVariantSetup } from './setup-write.ts'

/**
 * Validate a template's whole attribute-and-variant setup and write it, on a context the
 * caller already holds inside a transaction (the framework does not nest them). A refusal
 * returns before the first write, so a caller's transaction holds nothing of it.
 */
export const applyVariantSetup = async (
  ctx: Ctx,
  templateId: string,
  rawLines: unknown,
  rawVariants: unknown,
  options: { lockedTemplate?: Row; preserveManual?: boolean } = {},
): Promise<
  { ok: false; errors: Issue[] } | { ok: true; created: number; archived: number; deleted: number }
> => {
  const template = options.lockedTemplate ?? (await lockVariantTemplate(ctx, templateId))
  if (!template)
    return {
      ok: false,
      errors: [{ field: 'templateId', code: 'not_found', message: 'template không tồn tại' }],
    }
  if (template.type === 'combo') return comboRefusal('templateId', 'noVariants')
  const lines = readLines(rawLines)
  const variants = readVariants(rawVariants)
  const activeCount = variants.filter((variant) => variant.active).length
  if (activeCount > VARIANT_LIMIT) return variantLimitRefusal(activeCount)
  const previousLines = await ctx.db.select('product.TemplateAttributeLine', { templateId })
  await lockAttributes(ctx, [
    ...lines.map((line) => line.attributeId),
    ...previousLines.map((line) => line.attributeId),
  ])
  const [attributeRows, valueRows, productRows, lineRows] = await Promise.all([
    ctx.db.select('product.Attribute'),
    ctx.db.select('product.AttributeValue'),
    ctx.db.select('product.Product', { templateId }),
    ctx.db.select('product.TemplateAttributeLine', { templateId }),
  ])
  const manualCount = options.preserveManual
    ? productRows.filter(
        (row) => row.active !== false && /^(manual|archived|pending):/.test(String(row.combinationKey)),
      ).length
    : 0
  if (activeCount + manualCount > VARIANT_LIMIT) return variantLimitRefusal(activeCount + manualCount)
  // A line this function did not create keeps whatever id it has, and
  // `generateVariants` breaks ties on that stored id — so the order below has to
  // read it rather than assume the id this function would have minted.
  const heldLineIds = new Map(lineRows.map((row) => [String(row.attributeId), String(row.id)]))
  const lineIdOf = (attributeId: string): string =>
    heldLineIds.get(attributeId) ?? lineIdFor(templateId, attributeId)
  const attributes = new Map(attributeRows.map((row) => [String(row.id), row]))
  const values = new Map(valueRows.map((row) => [String(row.id), row]))

  const checked = await checkVariantSetup({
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
  })
  if (!checked.ok) return checked
  const { resolved, variantLines, existing, baseCode } = checked
  const plan = await prepareVariantSetupWrites({
    ctx,
    template,
    productRows,
    resolved,
    existing,
    preserveManual: options.preserveManual,
  })
  const { created, archived, deleted } = await writeVariantSetup({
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
    ...plan,
  })

  return { ok: true, created, archived, deleted }
}

export async function saveVariantSetupHandler(ctx: Ctx, args: Row) {
  const templateId = String(args.templateId)
  let result: Row
  try {
    result = await ctx.tx((tx) => applyVariantSetup(tx, templateId, args.lines, args.variants))
  } catch (error) {
    if (error instanceof VariantPolicyRefused) return error.result
    const refused = productCodeFailure(error, 'variants') ?? barcodeFailure(error, 'variants')
    if (refused) return refused
    throw error
  }
  if (!result.ok) return result
  return { ...result, setup: await variantSetupOf(ctx, templateId) }
}

export const variantSetupFunctions: Record<string, FnSpec> = {
  /**
   * Replace a template's attribute lines and variants with the submitted setup.
   *
   * Every active variant must pick exactly one value of every variant-creating
   * line, and no two variants may share a combination — the unique index on
   * `(templateId, combinationKey)` would refuse it anyway, but only after half the
   * rows were written, and without saying which rows collided.
   */
  saveVariantSetup: defineFn({
    input: { templateId: 'id', lines: 'json', variants: 'json' },
    output: {
      ok: 'bool',
      created: 'int?',
      archived: 'int?',
      deleted: 'int?',
      setup: 'json?',
      errors: 'json?',
    },
    effects: [
      ...BARCODE_EFFECTS,
      ...variantRetirementEffects,
      'read:product.Template',
      'read:product.Attribute',
      'write:product.Attribute',
      'read:product.AttributeValue',
      'read:product.TemplateAttributeLine',
      'read:product.TemplateAttributeValue',
      'read:product.Product',
      'read:product.ProductValue',
      'read:product_media.Media',
      'write:product.TemplateAttributeLine',
      'write:product.TemplateAttributeValue',
      'write:product.Product',
      'write:product.Template',
      'write:product.ProductValue',
      ...AUTHORIZATION_READ_EFFECTS,
    ],
    // The product page edits one variant through this call; a retried submit replays.
    idempotent: true,
    agent: true,
    handler: saveVariantSetupHandler,
  }),
}
