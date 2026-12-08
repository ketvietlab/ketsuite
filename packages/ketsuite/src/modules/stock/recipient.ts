import type { Row } from '@ketvietlab/ketjs'
import { loadCatalog } from '../address/loader.ts'

export const RECIPIENT_FIELDS = [
  'recipientName',
  'recipientPhone',
  'recipientProvince',
  'recipientCommune',
  'recipientStreet',
] as const
export const RECIPIENT_INPUT = Object.fromEntries(RECIPIENT_FIELDS.map((key) => [key, 'text?'])) as Record<
  string,
  'text?'
>
let loaded: ReturnType<typeof loadCatalog> | undefined
const catalog = () => (loaded ??= loadCatalog('VN', '2025-07-01'))

/** Codes, never labels, are persisted on the parcel. The bundled catalogue is immutable. */
export async function recipientDivisions(province?: string, search = '', limit = 100) {
  const fold = (value: string) =>
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .toLowerCase()
  return (await catalog()).divisions
    .filter((row) => (province ? row.level === 2 && row.parentCode === province : row.level === 1))
    .sort((a, b) =>
      String(a.shortName ?? a.officialName).localeCompare(String(b.shortName ?? b.officialName), 'vi'),
    )
    .map((row) => ({ id: row.code, name: province ? row.officialName : (row.shortName ?? row.officialName) }))
    .filter((row) => fold(row.name).includes(fold(search)))
    .slice(0, Math.min(1000, Math.max(1, limit)))
}

export async function checkRecipient(source: Row) {
  const values = Object.fromEntries(
    RECIPIENT_FIELDS.map((key) => [key, String(source[key] ?? '').trim()]),
  ) as Record<(typeof RECIPIENT_FIELDS)[number], string>
  const divisions = (await catalog()).divisions
  const province = divisions.find((row) => row.code === values.recipientProvince && row.level === 1)
  const commune = divisions.find(
    (row) => row.code === values.recipientCommune && row.level === 2 && row.parentCode === province?.code,
  )
  const errors: { field: string; messageKey: string }[] = []
  const invalid = (field: string, valid: boolean) => {
    if (!valid) errors.push({ field, messageKey: `stock.error.${field}` })
  }
  invalid('recipientName', !!values.recipientName && values.recipientName.length <= 120)
  const phone = values.recipientPhone!.replace(/[ +().-]/g, '')
  invalid('recipientPhone', /^\d{9,15}$/.test(phone))
  invalid('recipientProvince', !!province)
  invalid('recipientCommune', !!commune)
  invalid('recipientStreet', !!values.recipientStreet && values.recipientStreet.length <= 200)
  return {
    values: { ...values, recipientPhone: phone },
    errors,
    address: [values.recipientStreet, commune?.officialName, province?.officialName]
      .filter(Boolean)
      .join(', '),
  }
}
