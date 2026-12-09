// What the editor shows for one template: its attribute lines, values and variants.
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { type RecordImage, variantImagesOf } from '../record/images.ts'
import { decimalText } from './setup-shared.ts'

export type VariantSetupValue = { valueId: string; name: string; priceExtra: string }

export type VariantSetupLine = {
  attributeId: string
  name: string
  createVariant: string
  displayType: string
  values: VariantSetupValue[]
}

export type VariantSetupAttribute = {
  attributeId: string
  name: string
  createVariant: string
  values: Array<{ valueId: string; name: string; defaultPriceExtra?: string }>
}

export type VariantSetupVariant = {
  id: string
  /** The value chosen for each variant-creating attribute, by attribute id. */
  valueIds: Record<string, string>
  defaultCode: string | null
  barcode: string | null
  weight: string
  volume: string
  /** The variant's own sale price; null sells at the template price plus extras. */
  listPrice: string | null
  /** The variant's own HS code; null uses the template's. */
  hsCode: string | null
  active: boolean
  /** Primary first; empty without product_media or before the first upload. */
  images: RecordImage[]
}

export type VariantSetup = {
  templateId: string
  listPrice: string
  lines: VariantSetupLine[]
  catalogue: VariantSetupAttribute[]
  variants: VariantSetupVariant[]
}

const bySequence = (a: Row, b: Row) =>
  Number(a.sequence ?? 10) - Number(b.sequence ?? 10) || String(a.name).localeCompare(String(b.name))

/** Everything the editor shows for one template, in the order it shows it. */
export const variantSetupOf = async (ctx: Ctx, templateId: string): Promise<VariantSetup | null> => {
  const template = (await ctx.db.select('product.Template', { id: templateId }))[0]
  if (!template) return null
  const [attributeRows, valueRows, lineRows, templateValueRows, productRows, productValueRows] =
    await Promise.all([
      ctx.db.select('product.Attribute'),
      ctx.db.select('product.AttributeValue'),
      ctx.db.select('product.TemplateAttributeLine', { templateId }),
      ctx.db.select('product.TemplateAttributeValue'),
      ctx.db.select('product.Product', { templateId }),
      ctx.db.select('product.ProductValue'),
    ])
  const attributes = new Map(attributeRows.map((row) => [String(row.id), row]))
  const values = new Map(valueRows.map((row) => [String(row.id), row]))
  const lineIds = new Set(lineRows.map((row) => String(row.id)))
  const templateValues = new Map(
    templateValueRows.filter((row) => lineIds.has(String(row.lineId))).map((row) => [String(row.id), row]),
  )
  const lineAttribute = new Map(lineRows.map((row) => [String(row.id), String(row.attributeId)]))

  const lines: VariantSetupLine[] = lineRows
    .map((line) => ({ line, attribute: attributes.get(String(line.attributeId)) }))
    .filter((entry): entry is { line: Row; attribute: Row } => Boolean(entry.attribute))
    .sort((a, b) => bySequence(a.attribute, b.attribute))
    .map(({ line, attribute }) => ({
      attributeId: String(attribute.id),
      name: String(attribute.name),
      createVariant: String(attribute.createVariant ?? 'always'),
      displayType: String(attribute.displayType ?? 'select'),
      values: [...templateValues.values()]
        .filter((row) => String(row.lineId) === String(line.id))
        .map((row) => ({ row, value: values.get(String(row.valueId)) }))
        .filter((entry): entry is { row: Row; value: Row } => Boolean(entry.value))
        .sort((a, b) => bySequence(a.value, b.value))
        .map(({ row, value }) => ({
          valueId: String(value.id),
          name: String(value.name),
          priceExtra: decimalText(row.priceExtra),
        })),
    }))

  const catalogue: VariantSetupAttribute[] = attributeRows
    .filter((row) => row.active !== false)
    .sort(bySequence)
    .map((attribute) => ({
      attributeId: String(attribute.id),
      name: String(attribute.name),
      createVariant: String(attribute.createVariant ?? 'always'),
      values: valueRows
        .filter((value) => String(value.attributeId) === String(attribute.id))
        .sort(bySequence)
        .map((value) => ({
          valueId: String(value.id),
          name: String(value.name),
          defaultPriceExtra: decimalText(value.defaultPriceExtra),
        })),
    }))

  const chosen = new Map<string, Record<string, string>>()
  for (const link of productValueRows) {
    const templateValue = templateValues.get(String(link.templateAttributeValueId))
    if (!templateValue) continue
    const attributeId = lineAttribute.get(String(templateValue.lineId))
    if (!attributeId) continue
    const held = chosen.get(String(link.productId)) ?? {}
    held[attributeId] = String(templateValue.valueId)
    chosen.set(String(link.productId), held)
  }

  const combinationRows = productRows.filter((row) => String(row.combinationKey ?? '') !== '')
  for (const row of combinationRows) {
    const id = String(row.id)
    if (chosen.has(id) || /^(manual|archived|pending):/.test(String(row.combinationKey))) continue
    const historical: Record<string, string> = {}
    for (const valueId of String(row.combinationKey).split(',')) {
      const value = values.get(valueId)
      if (value) historical[String(value.attributeId)] = valueId
    }
    chosen.set(id, historical)
  }
  const images = await variantImagesOf(
    ctx,
    combinationRows.map((row) => String(row.id)),
  )
  const variants: VariantSetupVariant[] = combinationRows
    .sort(
      (a, b) =>
        Number(b.active !== false) - Number(a.active !== false) ||
        String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')) ||
        String(a.id).localeCompare(String(b.id)),
    )
    .map((row) => ({
      id: String(row.id),
      valueIds: chosen.get(String(row.id)) ?? {},
      defaultCode: row.defaultCode == null ? null : String(row.defaultCode),
      barcode: row.barcode == null ? null : String(row.barcode),
      weight: decimalText(row.weight),
      volume: decimalText(row.volume),
      listPrice: row.listPriceOverride == null ? null : String(row.listPriceOverride),
      hsCode: row.hsCode == null ? null : String(row.hsCode),
      active: row.active !== false,
      images: images.get(String(row.id)) ?? [],
    }))

  return { templateId, listPrice: decimalText(template.listPrice), lines, catalogue, variants }
}
