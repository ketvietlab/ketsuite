import { formatMoney } from '../../../../ui/money-format.ts'

export function paymentMoney(locale: string, amount: unknown, currency: string) {
  return formatMoney({ locale }, amount, currency)
}

export function paymentDay(locale: string, day: string) {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeZone: 'UTC' }).format(
    new Date(`${day.slice(0, 10)}T00:00:00.000Z`),
  )
}
