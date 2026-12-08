// The production orders the sale opened (manufacturing M11), only for a reader who may read them:
// the others get none, and a reader who may not open an order gets its number without a link.
// Server only.

import type { Row } from '@ketvietlab/ketjs'
import { formatNumber } from '../../../../ui/number-format.ts'
import { optionalRead } from '../../../backend/optional-read.ts'
import { dateTime, lookup } from './read.ts'
import type { OrderRead } from './read.ts'
import type { OrderProduction } from './types.ts'

export const orderProductions = async (read: OrderRead): Promise<OrderProduction[]> => {
  const { ctx, url, req, record, permissions, translator, lang, reportQuery } = read
  const made = read.creating
    ? []
    : await optionalRead<Row[]>(
        ctx,
        'manufacturing.listSaleProductions',
        { saleOrderId: read.orderId },
        url,
        req,
        [],
      )
  const units = made.length ? await lookup(read, 'uom.listUnits') : []
  // The latest record of use on each order (#2249), as the order's own log names its lines.
  const reportedProducts = [
    ...new Set(
      made.flatMap((row) =>
        (((row.latest as Row | null)?.lines as Row[] | undefined) ?? []).map((line) =>
          String(line.productId),
        ),
      ),
    ),
  ]
  const components = reportedProducts.length
    ? await lookup(read, 'product.listVariants', { ids: reportedProducts })
    : []
  const decimal = (value: number | string) => formatNumber(lang, value, 3)
  const latestOf = (row: Row) => {
    const latest = row.latest as Row | null | undefined
    if (!latest) return null
    const reporter = latest.reportedBy as Row | null
    return {
      by: reporter?.name ? String(reporter.name) : translator('sale_backend.production.reporterUnknown'),
      at: dateTime(read, latest.recordedAt, { dateStyle: 'medium', timeStyle: 'short' }),
      lines: ((latest.lines as Row[] | undefined) ?? []).map((line) => {
        const params = {
          product: String(
            components.find((entry) => entry.id === line.productId)?.displayName ?? line.productId,
          ),
          quantity: decimal(Number(line.consumed)),
          unit: String(units.find((unit) => unit.id === line.uomId)?.name ?? ''),
          pieces: line.pieces == null ? '' : decimal(Number(line.pieces)),
        }
        return translator(
          line.pieces == null
            ? 'sale_backend.production.reportLine'
            : 'sale_backend.production.reportLinePieces',
          params,
        ).trim()
      }),
    }
  }
  return made.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    state: String(row.state),
    stateLabel: translator(`sale_backend.production.state.${String(row.state)}`),
    productName: String(
      ((record.lines as Row[]) ?? []).find((line) => line.id === row.saleLineId)?.name ?? row.productId,
    ),
    quantity: [
      formatNumber(lang, Number(row.productQty), 3),
      units.find((unit) => unit.id === row.productUomId)?.name,
    ]
      .filter(Boolean)
      .join(' '),
    short: row.short === true,
    reported: row.reported === true,
    latest: latestOf(row),
    href: permissions.viewProduction
      ? `/admin/manufacturing/orders/${encodeURIComponent(String(row.id))}?${reportQuery}`
      : null,
  }))
}
