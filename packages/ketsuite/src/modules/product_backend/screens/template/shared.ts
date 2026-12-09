import { parseLocaleNumber } from 'faifo-design'
import { formatDateTime } from '../../../../ui/date-format.ts'
import { formatMoney } from '../../../../ui/money-format.ts'
import type { Context } from './types.ts'
import { formatNumber } from '../../../../ui/number-format.ts'

export const FORM_ID = 'product-record'
export { pageLang } from '../../page-lang.ts'
export const TRACKING = ['none', 'lot', 'serial'] as const
export const PATH = (id: string): string => `/admin/product/templates/${encodeURIComponent(id)}`
/** A record id as part of an element id: anything but a word character or a dash becomes a dash. */
export const domId = (id: string): string => id.replace(/[^\w-]/gu, '-')

/** The page's own words, `product_backend.ws.*`. */
export const t = (c: Context, key: string, params?: Record<string, unknown>): string =>
  c.t(`product_backend.ws.${key}`, params)

// ── Numbers and dates ────────────────────────────────────────────────────────
// What every card and line of this page shares. Numbers, money and dates are drawn by the
// suite's client-safe formatters (ui/number-format.ts, ui/money-format.ts, ui/date-format.ts);
// nothing here calls Intl.

/** A saved day (a supplier price's last day) in the reader's language. */
export const dayOf = (c: Context, value: string | Date): string =>
  formatDateTime(c.data.lang, value, { dateStyle: 'medium' })
/** A saved instant (the last change, an archive) in the reader's language. */
export const instantOf = (c: Context, value: string | Date): string =>
  formatDateTime(c.data.lang, value, { dateStyle: 'medium', timeStyle: 'short' })
export const present = (value: unknown): boolean =>
  value !== null && value !== undefined && String(value).trim() !== ''
export const num = (c: Context, value: unknown, digits = 0): string =>
  present(value) ? formatNumber(c.data.lang, Number(value), digits) : '—'
export const money = (c: Context, value: unknown): string =>
  present(value) ? formatMoney({ locale: c.data.lang }, value) : '—'
export const qty = (c: Context, value: unknown): string =>
  present(value) ? `${num(c, value, 3)}${c.data.uomName ? ` ${c.data.uomName}` : ''}` : '—'
/** A stored number as the reader types it: grouped, in their language. */
export const typed = (c: Context, value: unknown, digits = 0): string =>
  present(value) ? num(c, value, digits) : ''

/** A stored number as a localized number field takes it: the plain decimal ("1234.5"), blank when unset. */
export const plain = (value: unknown): string => {
  if (!present(value)) return ''
  const number = Number(value)
  return Number.isFinite(number) ? String(number) : String(value)
}

/**
 * A posted number as the server reads it. The page's number fields are localized
 * (`numberLocale`), so the design system's runtime has already put their plain decimal
 * ("1234.5") in the form data; text that is not one yet is read in the reader's language by
 * the design system's `parseLocaleNumber`. Blank is null, and text that is no number goes as
 * typed, for the save to refuse on its field.
 */
export const parseNumber = (raw: string, lang: 'vi' | 'en'): string | null => {
  const text = raw.replace(/₫/gu, '').trim()
  if (!text) return null
  if (/^-?\d+(\.\d+)?$/u.test(text)) return text
  return parseLocaleNumber(text, lang) || text
}
export const can = (c: Context, name: string): boolean => c.data.permissions[name] === true
/** Whether the page saves anything for this viewer: any of the three field groups. */
export const editable = (c: Context): boolean => can(c, 'save') || can(c, 'saveRecord')
/** The general fields, which `product.saveTemplate` opens; the other groups lock on their own. */
export const GENERAL_FIELDS = new Set([
  'name',
  'defaultCode',
  'saleOk',
  'saleVariantMode',
  'purchaseOk',
  'description',
  'listPrice',
  'compareAtPrice',
  'categoryId',
  'tagIds',
  'comboIds',
  'brandId',
  'uomId',
  'weight',
  'volume',
  'origin',
  // The days to deliver are saved with the general fields (P51): locked, the page says why once.
  'saleDelay',
])
export const seesMoney = (c: Context): boolean => can(c, 'money')
export const status = (c: Context): 'active' | 'inactive' | 'archived' => {
  if (!c.data.record.active) return 'archived'
  return c.data.record.saleOk === false ? 'inactive' : 'active'
}
