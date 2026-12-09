// The suite's one formatter for a date or an instant. Client-safe: it imports nothing, so a page
// bundle (a record page, an island) calls it as a server screen does. Money goes through
// `formatMoney` (money-format.ts), other numbers through `formatNumber` (number-format.ts).

const formatters = new Map<string, Intl.DateTimeFormat>()

/** The reader's language as Intl reads it: the pseudo-locale reads as English, none as Vietnamese. */
const dateLocale = (locale: string | null | undefined): string => (locale === 'qps' ? 'en' : locale || 'vi')

// One formatter per language and options, whatever order an options literal lists them in.
const optionsKey = (options: Intl.DateTimeFormatOptions): string =>
  JSON.stringify(
    Object.entries(options)
      .filter(([, value]) => value !== undefined)
      .sort(([left], [right]) => left.localeCompare(right, 'en')),
  )

const formatterFor = (locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat => {
  const key = `${locale}\0${optionsKey(options)}`
  const existing = formatters.get(key)
  if (existing) return existing
  const formatter = new Intl.DateTimeFormat(locale, options)
  formatters.set(key, formatter)
  return formatter
}

/**
 * A date or an instant in the reader's language. Formatters are made once per language and
 * options, so a table may call this in every cell. A string is read as `new Date(value)` reads it
 * (an ISO instant, or a saved day at UTC midnight). The caller decides what an absent value reads as.
 */
export const formatDateTime = (
  locale: string | null | undefined,
  value: Date | number | string,
  options: Intl.DateTimeFormatOptions = {},
): string =>
  formatterFor(dateLocale(locale), options).format(typeof value === 'string' ? new Date(value) : value)
