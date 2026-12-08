/** Civil reporting windows shared by the accounting overview and its prototype. */
import { isDateText } from '@ketvietlab/ketjs'
import { addCivilDays, civilDateAt, DEFAULT_ACCOUNTING_TIMEZONE, periodKey } from '../account/date.ts'

const DAY = 86_400_000

/**
 * The named windows the screen offers, in the order they are shown.
 *
 * A relative window is stored by its name, not by the dates it resolves to: a
 * bookmark of `period=last7` is still the last seven days tomorrow, while a
 * bookmark of the dates it happened to mean today is a frozen week that quietly
 * stops being what it says.
 */
export const PERIOD_PRESETS = [
  'today',
  'yesterday',
  'last7',
  'last14',
  'last30',
  'month',
  'lastMonth',
  'last90',
] as const

export type PeriodPreset = (typeof PERIOD_PRESETS)[number]

/** The window the screen is reporting on, and the one it compares against. */
export type Period = {
  from: string
  to: string
  previousFrom: string
  previousTo: string
  /** What the date inputs show: a day, not an instant. */
  fromDay: string
  toDay: string
  /**
   * Which choice produced it: a preset name, a four-digit year, or `custom` for
   * a window typed into the date fields. The screen marks it, and nothing else
   * decides which chip is current.
   */
  preset: string
}

const isDay = (value: string): boolean => isDateText(value)
const shift = (from: string, days: number): string => addCivilDays(from, days)

/**
 * What a named window means today.
 *
 * A "last N days" window ends today and counts today as one of them, which is
 * what a reader checking in at noon means by it — a window that stopped
 * yesterday would answer a question about the past while claiming to be current.
 */
const presetWindow = (name: string, now: Date, timezone: string): { from: string; to: string } | null => {
  const today = civilDateAt(now, timezone)
  const monthStart = `${periodKey(today)}-01`
  switch (name) {
    case 'today':
      return { from: today, to: today }
    case 'yesterday':
      return { from: shift(today, -1), to: shift(today, -1) }
    case 'last7':
      return { from: shift(today, -6), to: today }
    case 'last14':
      return { from: shift(today, -13), to: today }
    case 'last30':
      return { from: shift(today, -29), to: today }
    case 'last90':
      return { from: shift(today, -89), to: today }
    case 'month':
      return { from: monthStart, to: today }
    case 'lastMonth': {
      const end = shift(monthStart, -1)
      return { from: `${end.slice(0, 7)}-01`, to: end }
    }
    default:
      if (/^\d{4}-\d{2}$/.test(name) && isDay(`${name}-01`)) {
        const start = `${name}-01`
        // Day 32 always falls in the following civil month, including leap years.
        const next = `${shift(start, 31).slice(0, 7)}-01`
        return { from: start, to: shift(next, -1) }
      }
      // A year, which is the one window a reader names by a number.
      return /^\d{4}$/.test(name) ? { from: `${name}-01-01`, to: `${name}-12-31` } : null
  }
}

/**
 * The window from the URL, defaulting to the month in progress.
 *
 * Dates typed into the fields win over a named preset, because they are the more
 * specific thing the reader just did — and they arrive together, so a half-typed
 * range never silently narrows the screen.
 *
 * The comparison window is the same number of days ending the day before this
 * one opens, rather than "the previous calendar month". A user who asked for the
 * 1st to the 10th is comparing ten days, and answering with a thirty-one day
 * month would have made every figure on the screen look like a collapse.
 */
export const periodOf = (
  url: URL,
  now: Date = new Date(),
  timezone: string = DEFAULT_ACCOUNTING_TIMEZONE,
): Period => {
  const typed = {
    from: url.searchParams.get('dateFrom') ?? '',
    to: url.searchParams.get('dateTo') ?? '',
  }
  const named = url.searchParams.get('period') ?? ''
  const resolved = presetWindow(named, now, timezone)
  // A name nobody offers falls back to the month rather than to nothing: the
  // screen has to report on some window, and an empty one is not a period.
  const chosen =
    isDay(typed.from) && isDay(typed.to) && typed.to >= typed.from
      ? { from: typed.from, to: typed.to, preset: 'custom' }
      : resolved
        ? { ...resolved, preset: named }
        : { ...presetWindow('month', now, timezone)!, preset: 'month' }
  const span = Math.max(
    1,
    Math.round((new Date(chosen.to).getTime() - new Date(chosen.from).getTime()) / DAY) + 1,
  )
  const previousEnd = shift(chosen.from, -1)
  const previousStart = shift(previousEnd, -(span - 1))
  return {
    from: chosen.from,
    to: chosen.to,
    previousFrom: previousStart,
    previousTo: previousEnd,
    fromDay: chosen.from,
    toDay: chosen.to,
    preset: chosen.preset,
  }
}

/** Dates must come from the caller's authorized, company-scoped posted ledger. */
export const monthsOf = (dates: readonly string[]): string[] =>
  [...new Set(dates.filter(isDay).map((date) => date.slice(0, 7)))].sort().reverse()
