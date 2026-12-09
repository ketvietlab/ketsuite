import { defineFn } from '@ketvietlab/ketjs'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { accountingDateText, DEFAULT_ACCOUNTING_TIMEZONE } from '../../account/date.ts'
import { minorText, moneyMinor, scaleOf } from '../../account/money.ts'
import { company, ours, oursIn } from '../shared/scope.ts'

const indexBy = (rows: Row[], key: string) => new Map(rows.map((row) => [row[key], row]))

async function allocations(ctx: Ctx, receivables: Row[]) {
  const matches = (
    await oursIn(
      ctx,
      'account.PartialReconcile',
      'debitMoveId',
      receivables.map((line) => line.id),
    )
  ).filter((match) => match.state !== 'reversed')
  const credits = indexBy(
    await oursIn(
      ctx,
      'account.MoveLine',
      'id',
      matches.map((match) => match.creditMoveId),
    ),
    'id',
  )
  const moveIds = [...credits.values()].map((line) => line.moveId)
  const [moves, payments] = await Promise.all([
    oursIn(ctx, 'account.Move', 'id', moveIds),
    oursIn(ctx, 'account.Payment', 'moveId', moveIds),
  ])
  const movesById = indexBy(moves, 'id')
  const paymentsByMove = indexBy(payments, 'moveId')
  const receipts = indexBy(
    await oursIn(
      ctx,
      'sale.OrderPayment',
      'paymentId',
      payments.map((payment) => payment.id),
    ),
    'paymentId',
  )
  return matches.flatMap((match) => {
    const moveId = credits.get(match.creditMoveId)?.moveId
    const move = movesById.get(moveId)
    if (move?.state !== 'posted') return []
    const payment = paymentsByMove.get(moveId)
    const receipt = receipts.get(payment?.id)
    return [
      {
        id: match.id,
        name: payment?.name ?? move.name,
        amount: match.amount,
        date: payment?.date ?? match.date,
        method: receipt?.method ?? null,
      },
    ]
  })
}

export async function findSalesInvoice(ctx: Ctx, id: unknown) {
  const invoice = (await ours(ctx, 'account.Move', { id, moveType: 'out_invoice' }))[0]
  if (!invoice) return null
  const moveLines = await ours(ctx, 'account.MoveLine', { moveId: id })
  const sourceLines = await oursIn(
    ctx,
    'sale.OrderLine',
    'id',
    moveLines.map((line) => line.saleLineId),
  )
  const orders = await oursIn(
    ctx,
    'sale.Order',
    'id',
    sourceLines.map((line) => line.orderId),
  )
  if (!orders.length) return null
  return { invoice, moveLines, orders }
}

export async function readCustomerInvoice(ctx: Ctx, id: unknown) {
  const record = await findSalesInvoice(ctx, id)
  if (!record) return null
  const { invoice, moveLines, orders } = record

  const [accounts, partner, legalEntity] = await Promise.all([
    oursIn(
      ctx,
      'account.Account',
      'id',
      moveLines.map((line) => line.accountId),
    ),
    ctx.db.select('partner.Partner', { id: invoice.partnerId }).then((rows) => rows[0]),
    ctx.db.select('company.Company', { id: company(ctx) }).then((rows) => rows[0]),
  ])
  const accountsById = indexBy(accounts, 'id')
  const lines = moveLines
    .filter(
      (line) =>
        !line.displayType && String(accountsById.get(line.accountId)?.accountType).startsWith('income'),
    )
    .sort((a, b) => Number(a.sequence) - Number(b.sequence))
  const receivables = moveLines.filter(
    (line) => accountsById.get(line.accountId)?.accountType === 'asset_receivable',
  )
  const [units, taxes, payments] = await Promise.all([
    Promise.all(
      [...new Set(lines.map((line) => line.productUomId).filter(Boolean))].map(
        async (id) => (await ctx.db.select('uom.Unit', { id }))[0],
      ),
    ),
    oursIn(
      ctx,
      'account.Tax',
      'id',
      lines.flatMap((line) => (Array.isArray(line.taxIds) ? line.taxIds : [line.taxId])),
    ),
    allocations(ctx, receivables),
  ])
  const unitsById = indexBy(
    units.filter((unit): unit is Row => Boolean(unit)),
    'id',
  )
  const taxesById = indexBy(taxes, 'id')
  const scale = scaleOf(invoice.currency)
  const total = moneyMinor(invoice.amountTotal, scale)
  const due =
    invoice.state === 'posted'
      ? receivables.reduce((sum, line) => sum + moneyMinor(line.amountResidual, scale), 0n)
      : total
  const timezone = legalEntity?.accountingTimezone ?? DEFAULT_ACCOUNTING_TIMEZONE
  return {
    id: String(invoice.id),
    name: String(invoice.name),
    state: String(invoice.state),
    revision: Number(invoice.revision ?? 0),
    paymentState: String(invoice.paymentState),
    currency: String(invoice.currency),
    orders: orders.map((order) => ({ id: String(order.id), name: String(order.name) })),
    buyer: {
      name: String(partner?.name ?? ''),
      email: String(partner?.email ?? ''),
      taxCode: String(partner?.vat ?? ''),
    },
    date: accountingDateText(invoice.documentDate ?? invoice.invoiceDate ?? invoice.date, timezone),
    dueDate: invoice.invoiceDateDue ? accountingDateText(invoice.invoiceDateDue, timezone) : null,
    untaxed: String(invoice.amountUntaxed),
    tax: String(invoice.amountTax),
    total: String(invoice.amountTotal),
    paid: minorText(total - due, scale),
    due: minorText(due, scale),
    lines: lines.map((line) => ({
      id: String(line.id),
      name: String(line.name),
      quantity: String(line.quantity),
      unit: String(unitsById.get(line.productUomId)?.name ?? ''),
      price: String(line.priceUnit),
      taxes: (Array.isArray(line.taxIds) ? line.taxIds : [line.taxId])
        .map((taxId) => taxesById.get(taxId)?.name)
        .filter(Boolean)
        .join(', '),
      amount: minorText(-moneyMinor(line.balance, scale), scale),
    })),
    payments: payments.map((payment) => ({
      id: String(payment.id),
      name: String(payment.name),
      amount: String(payment.amount),
      method: payment.method ? String(payment.method) : null,
      date: accountingDateText(payment.date, timezone),
    })),
  }
}

export type CustomerInvoice = NonNullable<Awaited<ReturnType<typeof readCustomerInvoice>>>

export const customerInvoiceReadEffects = [
  'read:account.Move',
  'read:account.MoveLine',
  'read:account.Account',
  'read:account.Tax',
  'read:account.PartialReconcile',
  'read:account.Payment',
  'read:sale.OrderPayment',
  'read:sale.OrderLine',
  'read:sale.Order',
  'read:partner.Partner',
  'read:company.Company',
  'read:uom.Unit',
]

// The sale contract test names every handler `<function>Handler`.
async function getCustomerInvoiceHandler(ctx: Ctx, args: Row) {
  return readCustomerInvoice(ctx, args.id)
}

export const customerInvoiceRead = defineFn({
  input: { id: 'id' },
  effects: customerInvoiceReadEffects,
  handler: getCustomerInvoiceHandler,
})
