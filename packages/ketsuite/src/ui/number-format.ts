// The suite's one formatter for a number that is not an amount of money: a quantity, a
// rate, a count. Money goes through `formatMoney` (money-format.ts); a number the reader
// types goes through the design system's `formatLocaleNumber`/`parseLocaleNumber`.
// Client-safe: views and islands import it as server screens do.

const formatters = new Map<string, Intl.NumberFormat>()

/** The reader's language as Intl reads it: the pseudo-locale reads as English, none as Vietnamese. */
export const numberLocale = (locale: string | null | undefined): string =>
  locale === 'qps' ? 'en' : locale || 'vi'

const formatterFor = (locale: string, digits: number): Intl.NumberFormat => {
  const key = `${locale}\0${digits}`
  const existing = formatters.get(key)
  if (existing) return existing
  const formatter = new Intl.NumberFormat(locale, { maximumFractionDigits: digits })
  formatters.set(key, formatter)
  return formatter
}

/**
 * A number in the reader's own marks ("1.234,5" in Vietnamese, "1,234.5" in English),
 * rounded to at most `digits` decimals and never padded. The caller decides what an
 * absent value reads as (a dash, zero, nothing): this formats the number it is given.
 * A decimal string is formatted as the exact value it writes.
 */
export const formatNumber = (
  locale: string | null | undefined,
  value: number | bigint | string,
  digits = 0,
): string => {
  const format = formatterFor(numberLocale(locale), digits).format as unknown as (
    amount: number | bigint | string,
  ) => string
  return format(value)
}
