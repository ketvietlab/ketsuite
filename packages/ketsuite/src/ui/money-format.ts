import type { Translator } from '@ketvietlab/ketjs'

const DEFAULT_CURRENCY = 'VND'
const formatters = new Map<string, Intl.NumberFormat>()
const DECIMAL_TEXT = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/u

const currencyCode = (value: unknown): string => {
  const code = String(value ?? '')
    .trim()
    .toUpperCase()
  return /^[A-Z]{3}$/.test(code) ? code : DEFAULT_CURRENCY
}

const localeCode = (value: string): string => (value === 'qps' ? 'en' : value || 'vi')

/** A ceiling below the currency's own decimals would be refused by Intl; the currency's wins. */
const wideEnough = (currency: string, digits: number | undefined): number | undefined => {
  if (digits === undefined) return undefined
  const own =
    new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 0
  return Math.max(own, Math.min(Math.trunc(digits), 20))
}

const formatterFor = (
  locale: string,
  currency: string,
  compact: boolean,
  digits: number | undefined,
): Intl.NumberFormat => {
  const key = `${locale}\0${currency}\0${compact}\0${digits ?? ''}`
  const existing = formatters.get(key)
  if (existing) return existing

  const formatter = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    ...(compact ? { notation: 'compact' as const, maximumFractionDigits: 1 } : {}),
    ...(!compact && digits !== undefined ? { maximumFractionDigits: digits } : {}),
  })
  formatters.set(key, formatter)
  return formatter
}

/**
 * Format a major-unit business amount with the active UI locale and its ISO currency.
 *
 * `compact` rounds to the locale's own magnitude word — "286,4 Tr ₫" in Vietnamese,
 * "₫286.4M" in English. It is for a caption under a figure, where the exact đồng is
 * neither readable nor the point; anything a person reconciles against keeps every
 * digit, which is why exact is the default and compact has to be asked for.
 *
 * `maximumFractionDigits` is for an amount that is finer than the currency's own
 * precision and must read as stored: a unit cost (12.345,678 ₫), a rate before it is
 * rounded into a total. A total never asks for it. It only raises the ceiling: the
 * currency's own decimals (two for USD) still show.
 */
export const formatMoney = (
  _: Pick<Translator, 'locale'>,
  value: unknown,
  currency?: unknown,
  options?: { compact?: boolean; maximumFractionDigits?: number },
): string => {
  if (value === null || value === undefined || value === '') return '—'

  if (typeof value === 'number' && !Number.isFinite(value)) return String(value)
  if (typeof value === 'string' && !DECIMAL_TEXT.test(value.trim())) return value
  if (!['string', 'number', 'bigint'].includes(typeof value)) return String(value)

  const code = currencyCode(currency)
  const formatter = formatterFor(
    localeCode(_.locale),
    code,
    options?.compact === true,
    wideEnough(code, options?.maximumFractionDigits),
  )
  // ECMA-402 accepts a decimal string as an exact mathematical value. Keeping
  // database decimals as strings here avoids changing 9,007,199,254,740,993 to
  // 9,007,199,254,740,992 merely to add grouping and a currency sign. TypeScript's
  // older Intl declaration still lists only number/bigint, hence the narrow cast.
  const format = formatter.format as unknown as (amount: string | number | bigint) => string
  return format(typeof value === 'number' && Object.is(value, -0) ? 0 : (value as string | number | bigint))
}
