import { defineFn } from '@ketvietlab/ketjs'
import {
  customerInvoiceReportData,
  reportFunctions as accountReportFunctions,
  reports as accountReports,
} from '../../account/reports.ts'
import { findSalesInvoice } from '../invoice/invoice-read.ts'
import type { FnSpec, ReportDef, Row } from '@ketvietlab/ketjs'
import { minorText, moneyMinor, scaleOf } from '../../account/money.ts'
import { ours } from '../shared/scope.ts'

/**
 * The printed face of an order.
 *
 * Quotation, sales order and proforma estimate are one layout under three titles, so
 * the three cannot drift apart in the details a customer reads first: how long
 * the price holds, what the reference is, which unit a quantity is counted in,
 * and how the customer is expected to pay.
 */
const template = (title: string, note?: string) => `<report paper="A4" margin="42">
  <header><row gap="6"><text size="10" weight="bold" tone="accent">{{ company.name }}</text><text size="8" weight="semibold" tone="muted" align="right">KETSUITE · SALES</text></row></header>
  <text size="9" weight="semibold" tone="accent" gap="12">{{ '${title}' | _ }}</text>
  ${note ? `<text size="8" tone="muted" gap="4">{{ '${note}' | _ }}</text>\n  ` : ''}<text size="24" weight="bold" gap="14">{{ name }}</text>
  <row gap="6"><text size="9" weight="semibold">{{ 'sale.report.number' | _ }} · {{ name }}</text><text size="9" tone="muted" align="right">{{ 'sale.report.date' | _ }} · {{ dateOrder | date }}</text></row>
  <row gap="12">{% if validityDate %}<text size="9" tone="muted">{{ 'sale.report.validity' | _ }} · {{ validityDate | date }}</text>{% endif %}{% if clientOrderRef %}<text size="9" tone="muted" align="right">{{ 'sale.report.reference' | _ }} · {{ clientOrderRef }}</text>{% endif %}</row>
  <text size="8" weight="semibold" tone="muted" gap="3">{{ 'sale.report.customer' | _ }}</text>
  <text size="12" weight="semibold" gap="18">{{ partner.name }}</text>
  {% for block in blocks %}
  {% if block.kind == 'section' %}<text size="11" weight="semibold" gap="8">{{ block.name }}{% if block.optional %} · {{ 'sale.report.optional' | _ }}{% endif %}</text>
  {% endif %}{% if block.kind == 'note' %}<text size="9" tone="muted" gap="6">{{ block.name }}</text>
  {% endif %}{% if block.kind == 'lines' %}
  <table>{% if block.header %}<thead><tr><th>{{ 'sale.report.description' | _ }}</th><th>{{ 'sale.report.quantity' | _ }}</th><th>{{ 'sale.report.uom' | _ }}</th><th>{{ 'sale.report.unitPrice' | _ }}</th><th>{{ 'sale.report.discount' | _ }}</th><th>{{ 'sale.report.subtotal' | _ }}</th></tr></thead>{% endif %}
  <tbody>{% for line in block.lines %}<tr><td>{{ line.name }}</td><td>{{ line.productUomQty }}</td><td>{{ line.uomName }}</td><td>{{ line.priceUnit | amount: currency }}</td><td>{{ line.discount }}</td><td>{{ line.priceSubtotal | amount: currency }}</td></tr>{% endfor %}</tbody></table>
  {% endif %}{% if block.kind == 'subtotal' %}<text size="9" weight="semibold" align="right" gap="10">{{ 'sale.report.sectionSubtotal' | _ }} · {{ block.name }} · {{ block.amount | amount: currency }}</text>{% endif %}
  {% endfor %}
  {% if discountTotal %}<text size="9" tone="muted" align="right" gap="5">{{ 'sale.report.itemsTotal' | _ }} · {{ itemsTotal | amount: currency }}</text>
  <text size="9" tone="muted" align="right" gap="5">{{ 'sale.report.discountTotal' | _ }} · {{ discountTotal | amount: currency }}</text>{% endif %}
  <text size="9" tone="muted" align="right" gap="5">{{ 'sale.report.untaxed' | _ }} · {{ amountUntaxed | amount: currency }}</text>
  {% for tax in taxes %}<text size="9" tone="muted" align="right" gap="7">{% if tax.name %}{{ tax.name }}{% else %}{{ 'sale.report.tax' | _ }}{% endif %} · {{ tax.amount | amount: currency }}</text>
  {% endfor %}
  <text size="15" weight="bold" tone="accent" align="right" gap="4">{{ 'sale.report.total' | _ }} · {{ amountTotal | amount: currency }}</text>
  {% if paymentTermName %}<text size="8" weight="semibold" tone="muted" gap="10">{{ 'sale.report.paymentTerm' | _ }}</text><text size="9" gap="4">{{ paymentTermName }}</text>{% endif %}
  {% if notes %}<text size="8" weight="semibold" tone="muted" gap="8">{{ 'sale.report.notes' | _ }}</text><text size="9" gap="4">{{ notes }}</text>{% endif %}
  <footer><row gap="0"><text size="8" weight="semibold" tone="muted">{{ company.name }}</text><text size="8" tone="muted" align="right">{page} / {pages}</text></row></footer>
</report>`

/**
 * The order behind a printed document, or nothing.
 *
 * The read is narrowed to the active company. `/reports/{report}/{id}` calls a
 * report's source with only the record id and enforces nothing itself, so an
 * unnarrowed select here hands a user who holds two companies the other
 * company's document for any id they can guess. `ours` is the same helper the
 * rest of `sale` reads through.
 */
async function data(ctx: Parameters<FnSpec['handler']>[0], id: unknown, states: string[]) {
  const order = (await ours(ctx, 'sale.Order', { id }))[0]
  if (!order || !states.includes(String(order.state))) return null
  const company = ctx.scope.company
    ? (await ctx.db.select('company.Company', { id: ctx.scope.company }))[0]
    : null
  const companyParty = company ? (await ctx.db.select('partner.Partner', { id: company.partnerId }))[0] : null
  const partner = (await ctx.db.select('partner.Partner', { id: order.partnerId }))[0]
  const paymentTerm = order.paymentTermId
    ? (await ctx.db.select('account.PaymentTerm', { id: order.paymentTermId }))[0]
    : null
  const lines = (await ours(ctx, 'sale.OrderLine', { orderId: id })).sort(
    (a, b) => Number(a.sequence) - Number(b.sequence) || String(a.id).localeCompare(String(b.id)),
  )
  // A quantity without its unit is not a quantity a customer can check.
  const units = new Map((await ctx.db.select('uom.Unit')).map((unit) => [String(unit.id), String(unit.name)]))
  const printableLines: Row[] = lines.map((line) => ({
    ...line,
    uomName: units.get(String(line.productUomId)) ?? '',
  }))
  // The public report grammar has no merged table cells. Compose structural text
  // blocks and contiguous commercial tables with the same six-column layout.
  const scale = scaleOf(order.currency)
  const blocks: Row[] = []
  // A section closes at the next section or at the end of the document and
  // prints what its own commercial rows add up to. An optional section whose
  // rows the customer has not chosen holds zero quantities, so it totals zero
  // and the order total never counted it (D25).
  let open: { name: unknown; amount: bigint; rows: number } | null = null
  const close = () => {
    if (open?.rows) blocks.push({ kind: 'subtotal', name: open.name, amount: minorText(open.amount, scale) })
    open = null
  }
  for (const line of printableLines) {
    // An order-level discount or reward is appended after the last row. It
    // belongs to the whole order, so it closes the section it lands in and is
    // summed with the totals instead of with that section.
    if (line.displayType === 'section' || DISCOUNT_KINDS.has(String(line.lineKind))) close()
    if (line.displayType === 'section' || line.displayType === 'note') {
      if (line.displayType === 'section') open = { name: line.name, amount: 0n, rows: 0 }
      blocks.push({
        kind: line.displayType,
        name: line.name,
        optional: line.displayType === 'section' && line.optionalSection === true,
      })
    } else {
      if (open) {
        open.amount += moneyMinor(line.priceSubtotal ?? 0, scale)
        open.rows += 1
      }
      let block = blocks.at(-1)
      if (block?.kind !== 'lines') {
        block = { kind: 'lines', header: !blocks.some((held) => held.kind === 'lines'), lines: [] }
        blocks.push(block)
      }
      ;(block.lines as Row[]).push(line)
    }
  }
  close()
  const commercial = printableLines.filter((line) => !line.displayType)
  return {
    ...order,
    company: companyParty ?? { name: '' },
    partner: partner ?? { name: '' },
    paymentTermName: paymentTerm ? String(paymentTerm.name) : null,
    lines: printableLines,
    blocks,
    // Discount and reward rows are printed where they sit and summed here, so the
    // goods total, the discount and the untaxed amount read as one subtraction.
    itemsTotal: minorText(
      commercial
        .filter((line) => !DISCOUNT_KINDS.has(String(line.lineKind)))
        .reduce((sum, line) => sum + moneyMinor(line.priceSubtotal ?? 0, scale), 0n),
      scale,
    ),
    discountTotal: discountTotal(commercial, scale),
    taxes: taxRows(commercial, order.amountTax, scale),
  }
}

/**
 * What the discount and reward rows take off, or null when they take off nothing:
 * a free-product reward is printed as its own row but adds no Goods/Discount pair.
 */
export function discountTotal(lines: Row[], scale: number): string | null {
  const amount = lines
    .filter((line) => DISCOUNT_KINDS.has(String(line.lineKind)))
    .reduce((sum, line) => sum + moneyMinor(line.priceSubtotal ?? 0, scale), 0n)
  return amount === 0n ? null : minorText(amount, scale)
}

/**
 * The order's tax, one row per tax code.
 *
 * Each line stores the share every tax took when it was last quoted
 * (`taxEvidence`) next to its untaxed and taxed amounts, which are what the
 * order total is summed from. A line whose shares no longer add up to its own
 * tax (written before evidence was kept, or re-quoted without it) gives its tax
 * to its only code when it has one. When the codes still cannot account for the
 * order's tax, one unnamed row prints the order's own figure: the document never
 * shows taxes that disagree with its total. A code that took nothing is left out.
 */
export function taxRows(lines: Row[], amountTax: unknown, scale: number): Row[] {
  const total = moneyMinor(amountTax ?? 0, scale)
  const codes = new Map<string, { name: string; amount: bigint }>()
  let unassigned = false
  for (const line of lines) {
    if (line.priceSubtotalIncl == null) {
      unassigned = true
      continue
    }
    const own = moneyMinor(line.priceSubtotalIncl, scale) - moneyMinor(line.priceSubtotal ?? 0, scale)
    const evidence = (line.taxEvidence as { taxes?: Row[] } | null)?.taxes
    const taxes = Array.isArray(evidence) ? evidence : []
    const shares = taxes.map((tax) => moneyMinor(tax.share ?? 0, scale))
    const add = (tax: Row, amount: bigint) => {
      const key = String(tax.id)
      const held = codes.get(key) ?? { name: String(tax.name ?? ''), amount: 0n }
      held.amount += amount
      codes.set(key, held)
    }
    if (taxes.length && shares.reduce((sum, share) => sum + share, 0n) === own)
      for (const [at, tax] of taxes.entries()) add(tax, shares[at]!)
    else if (taxes.length === 1) add(taxes[0]!, own)
    else if (own !== 0n) unassigned = true
  }
  // A code that took nothing (only on an unchosen optional row, say) is not printed.
  const charged = [...codes.values()].filter((code) => code.amount !== 0n)
  const named = charged.reduce((sum, code) => sum + code.amount, 0n)
  if (unassigned || !charged.length || named !== total)
    return [{ name: null, amount: minorText(total, scale) }]
  return charged.map((code) => ({ name: code.name, amount: minorText(code.amount, scale) }))
}

const DISCOUNT_KINDS = new Set(['discount', 'reward'])

const effects = [
  'read:sale.Order',
  'read:sale.OrderLine',
  'read:company.Company',
  'read:partner.Partner',
  'read:account.PaymentTerm',
  'read:uom.Unit',
]
const output = {
  id: 'id',
  name: 'text',
  dateOrder: 'datetime',
  validityDate: 'datetime?',
  clientOrderRef: 'text?',
  notes: 'text?',
  currency: 'text',
  amountUntaxed: 'decimal',
  amountTax: 'decimal',
  amountTotal: 'decimal',
  paymentTermName: 'text?',
  company: 'json',
  partner: 'json',
  lines: 'json',
  blocks: 'json',
  itemsTotal: 'decimal',
  discountTotal: 'decimal?',
  taxes: 'json',
}
export const reportFunctions: Record<string, FnSpec> = {
  getCustomerInvoiceReport: defineFn({
    ...accountReportFunctions.getCustomerInvoiceReport!,
    effects: [
      ...accountReportFunctions.getCustomerInvoiceReport!.effects!,
      'read:sale.OrderLine',
      'read:sale.Order',
    ],
    handler: async (ctx, args) =>
      (await findSalesInvoice(ctx, args.id)) ? customerInvoiceReportData(ctx, args.id) : null,
  }),
  // A cancelled order prints as a quotation: it is listed with the quotations
  // and `resetOrder` returns it to draft, so that is the document it is. It used
  // to print nothing at all, which left no record of what was cancelled.
  getQuotationReport: defineFn({
    input: { id: 'id' },
    output,
    effects,
    handler: (ctx, args) => data(ctx, args.id, ['draft', 'sent', 'cancel']),
  }),
  getSalesOrderReport: defineFn({
    input: { id: 'id' },
    output,
    effects,
    handler: (ctx, args) => data(ctx, args.id, ['sale']),
  }),
  // A proforma estimate is how an order asks to be paid before there is an invoice to
  // pay against. It is not an accounting document and never posts.
  getProformaReport: defineFn({
    input: { id: 'id' },
    output,
    effects,
    handler: (ctx, args) => data(ctx, args.id, ['sent', 'sale']),
  }),
}

export const reports: Record<string, ReportDef> = {
  customerInvoice: { ...accountReports.customerInvoice!, source: 'sale.getCustomerInvoiceReport' },
  quotation: {
    title: 'sale.report.quotation',
    target: 'sale.Order',
    source: 'sale.getQuotationReport',
    template: template('sale.report.quotation'),
    filename: 'quotation',
  },
  salesOrder: {
    title: 'sale.report.salesOrder',
    target: 'sale.Order',
    source: 'sale.getSalesOrderReport',
    template: template('sale.report.salesOrder'),
    filename: 'sales-order',
  },
  proforma: {
    title: 'sale.report.proforma',
    target: 'sale.Order',
    source: 'sale.getProformaReport',
    template: template('sale.report.proforma', 'sale.report.proformaNote'),
    filename: 'proforma-invoice',
  },
}
