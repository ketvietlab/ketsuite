// Small value helpers the variant setup's read, check and write steps share.
export type Issue = { field: string; message?: string; code: string; params?: Record<string, unknown> }

export const decimalText = (value: unknown, fallback = '0'): string => {
  const raw = String(value ?? '').trim()
  return raw === '' ? fallback : raw
}

export const isDecimal = (value: string): boolean => /^-?\d+(\.\d+)?$/.test(value)

export const lineIdFor = (templateId: string, attributeId: string): string => `${templateId}:${attributeId}`
export const templateValueIdFor = (lineId: string, valueId: string): string => `${lineId}:${valueId}`

export const text = (value: unknown): string | null => {
  const raw = String(value ?? '').trim()
  return raw === '' ? null : raw
}
