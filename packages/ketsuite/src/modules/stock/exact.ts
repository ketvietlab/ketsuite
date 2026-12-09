import { moneyMinor as exactMinor } from '../account/money.ts'

/**
 * Exact money for stock: pure, so a page can compute in the browser what the server books. Drivers hand
 * decimals back as text or numbers; money math takes exact text.
 */
export const moneyMinor = (value: unknown, scale: number): bigint =>
  exactMinor(
    typeof value === 'number' ? value.toFixed(Math.max(scale, 6)) : String(value ?? '0').trim() || '0',
    scale,
  )

/** round(numerator × multiplier ÷ divisor), half away from zero. */
export const share = (numerator: bigint, multiplier: bigint, divisor: bigint): bigint => {
  if (divisor === 0n) return 0n
  const product = numerator * multiplier
  const negative = product < 0n !== divisor < 0n
  const magnitude = (product < 0n ? -product : product) * 2n + (divisor < 0n ? -divisor : divisor)
  const rounded = magnitude / (2n * (divisor < 0n ? -divisor : divisor))
  return negative ? -rounded : rounded
}
