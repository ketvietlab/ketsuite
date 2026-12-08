// The submitted setup: attribute lines and variant rows, read leniently from the request payload.
import { hsCodeDigits } from '../identity/hs-code.ts'
import { decimalText, text } from './setup-shared.ts'

export type LineInput = {
  attributeId: string
  values: Array<{ valueId: string; priceExtra: string; priceSpecified: boolean }>
}
export type VariantInput = {
  id: string | null
  valueIds: Record<string, string>
  defaultCode: string | null
  codeSpecified: boolean
  barcode: string | null
  barcodeSpecified: boolean
  weight: string
  weightSpecified: boolean
  volume: string
  volumeSpecified: boolean
  listPrice: string | null
  listPriceSpecified: boolean
  hsCode: string | null
  hsCodeSpecified: boolean
  active: boolean
}

export const readLines = (raw: unknown): LineInput[] =>
  (Array.isArray(raw) ? raw : []).map((entry) => {
    const line = (entry ?? {}) as Record<string, unknown>
    return {
      attributeId: String(line.attributeId ?? ''),
      values: (Array.isArray(line.values) ? line.values : []).map((item) => {
        const value = (item ?? {}) as Record<string, unknown>
        return {
          valueId: String(value.valueId ?? ''),
          priceExtra: decimalText(value.priceExtra),
          priceSpecified: Object.hasOwn(value, 'priceExtra'),
        }
      }),
    }
  })

export const readVariants = (raw: unknown): VariantInput[] =>
  (Array.isArray(raw) ? raw : []).map((entry) => {
    const variant = (entry ?? {}) as Record<string, unknown>
    const valueIds = (variant.valueIds ?? {}) as Record<string, unknown>
    return {
      id: text(variant.id),
      valueIds: Object.fromEntries(
        Object.entries(valueIds).map(([key, value]) => [key, String(value ?? '')]),
      ),
      defaultCode: text(variant.defaultCode),
      codeSpecified: Object.hasOwn(variant, 'defaultCode'),
      barcode: text(variant.barcode),
      barcodeSpecified: Object.hasOwn(variant, 'barcode'),
      weight: decimalText(variant.weight),
      weightSpecified: Object.hasOwn(variant, 'weight'),
      volume: decimalText(variant.volume),
      volumeSpecified: Object.hasOwn(variant, 'volume'),
      listPrice: text(variant.listPrice),
      listPriceSpecified: Object.hasOwn(variant, 'listPrice'),
      hsCode: hsCodeDigits(variant.hsCode),
      hsCodeSpecified: Object.hasOwn(variant, 'hsCode'),
      active: variant.active !== false,
    }
  })
