// The order page's one read: the record (or the defaults of a new one), what the viewer may do,
// the choices its pickers offer and the words, as `/admin/sales/record/{id}/context` answers it.
// It reads through public functions so live company, branch and grant checks stay authoritative.
// The parts that stand alone are beside it: permissions.ts, display.ts, production-rows.ts and
// history-rows.ts.

import { randomUUID } from 'node:crypto'
import { dateBucket, json, text } from '@ketvietlab/ketjs'
import type { Route, Row, ServeContext } from '@ketvietlab/ketjs'
import { mayFor, recordIslandsFor } from '../../../../ui/fill-needs.ts'
import { formatMoney } from '../../../../ui/format.ts'
import { addDecimals } from '../../../account/money.ts'
import { formIssueMessages } from '../../../backend/forms.ts'
import { optionalRead } from '../../../backend/optional-read.ts'
import { localeQuery, timezoneOf } from '../../../backend/screen.ts'
import { rewardSummary } from '../../../loyalty_sale/reward-summary.ts'
import { defaultPricelistId } from '../../../pricing/defaults.ts'
import { defaultWarehouseId } from '../../../stock/default-warehouse.ts'
import { USER_RECORD_LABELS } from '../../../user/modal-labels.ts'
import { creditSummary } from '../customers/credit-summary.ts'
import type { OrderPayments } from '../order-payments/types.ts'
import { orderDates, orderDisplay } from './display.ts'
import { orderHistory } from './history-rows.ts'
import { paymentTermAccess } from './payment-term-picker.ts'
import { orderPermissions, quotationBenefits } from './permissions.ts'
import { orderProductions } from './production-rows.ts'
import { lookup } from './read.ts'
import type { OrderRead } from './read.ts'

const COLLABORATION = 'sale_backend:order.collaboration'
// A cancelled order is listed with the quotations and returns to draft, so it prints as one.
const REPORTS: Record<string, string[]> = {
  draft: ['sale.quotation'],
  sent: ['sale.quotation', 'sale.proforma'],
  sale: ['sale.salesOrder', 'sale.proforma'],
  cancel: ['sale.quotation'],
}
const MESSAGE_PREFIXES = [
  'sale_template.',
  'loyalty_sale.',
  'loyalty.',
  'stock_backend.state.',
  'sale_backend.',
  'sale.',
  'backend.relation.',
  // The customer picker creates a partner on the spot.
  'partner_backend.field.',
  'partner.kind.',
]

/** The unit price steps of the lines that follow the pricelist: priced again when the quantity changes. */
const priceStepsOf = async (read: OrderRead) => {
  const steps = new Map<string, unknown>()
  if (read.creating || !read.permissions.listLinePrices) return steps
  const ids = [
    ...new Set(
      ((read.record.lines as Row[]) ?? [])
        .filter(
          (line) =>
            line.productId &&
            !line.comboParentId &&
            line.comboBasePrice == null &&
            line.priceAutomatic === true,
        )
        .map((line) => String(line.productId)),
    ),
  ]
  for (const productId of ids)
    for (const unit of await lookup(read, 'sale.listLinePrices', {
      orderId: read.orderId,
      productId,
      quantity: '0',
    }))
      steps.set(productId + '|' + String(unit.id), unit.priceSteps)
  return steps
}

/** The reports this state prints, as links keeping the page's company and branch. */
const reportsOf = async (read: OrderRead) =>
  read.creating
    ? []
    : (await read.ctx.reportsOf(read.url, read.req, 'sale.Order'))
        .filter((report) => (REPORTS[String(read.record.state)] ?? []).includes(report.id))
        .map((report) => ({
          // The menu names the document in sentence case; the report's own title is the printed heading.
          label: read.translator(`sale_backend.print.${report.id.replace(/^sale\./, '')}`),
          href: `/reports/${encodeURIComponent(report.id)}/${encodeURIComponent(String(read.record.id))}?${read.reportQuery}`,
        }))

export const saleOrderContext =
  (ctx: ServeContext): Route =>
  async (url, req, params) => {
    if (req.method !== 'GET') return text('GET', { status: 405 })
    const creating = params.id === 'new'
    if (!(await ctx.allows(creating ? 'sale.createOrder' : 'sale.getOrder', url, req)))
      return text('Forbidden', { status: 403 })
    const record = creating
      ? { id: '', name: '', state: 'draft', lines: [], pickings: [], invoices: [] }
      : ((await ctx.call('sale.getOrder', { id: params.id }, url, req)) as Row | null)
    if (!record) return text('Not found', { status: 404 })
    const manifest = await ctx.live(req)
    const lang = ctx.localeOf(url, req) === 'en' ? 'en' : 'vi'
    // Reports and linked records keep the page's company and branch.
    const reportQuery = new URLSearchParams({ lang })
    for (const key of ['company', 'branch'])
      if (url.searchParams.has(key)) reportQuery.set(key, url.searchParams.get(key)!)
    const read: OrderRead = {
      ctx,
      url,
      req,
      orderId: params.id,
      creating,
      record,
      permissions: {},
      lang,
      timezone: await timezoneOf(ctx, url, req),
      translator: ctx.translate(lang),
      reportQuery,
    }
    const { permissions, translator } = read
    Object.assign(permissions, await orderPermissions(read, manifest))
    let orderPayments: OrderPayments | null = null
    let orderPaymentsError = false
    if (!creating && ctx.deploymentName === 'commerce' && permissions.getOrderPayments) {
      try {
        orderPayments = await optionalRead<OrderPayments | null>(
          ctx,
          'sale.getOrderPayments',
          { orderId: params.id },
          url,
          req,
          null,
        )
      } catch {
        orderPaymentsError = true
      }
    }
    const benefits = await quotationBenefits(read)
    const paymentTerms = await paymentTermAccess(manifest, (fn) => ctx.allows(fn, url, req))
    const [listed, companies, variants, warehouses, pricelists, terms, taxes, lineCosts, paymentMethods] =
      await Promise.all([
        lookup(read, 'partner.listPartners', { limit: 200, customers: true }),
        creating ? lookup(read, 'company.listCompanies') : [],
        permissions.addLine ? lookup(read, 'product.listVariants', { saleOk: true, limit: 200 }) : [],
        // Saved orders name their warehouse, pricelist and terms in the summary.
        lookup(read, 'stock.listWarehouses'),
        lookup(read, 'pricing.listPricelists'),
        lookup(read, 'account.listPaymentTerms'),
        permissions.addLine ? lookup(read, 'account.listTaxes', { typeTaxUse: 'sale' }) : [],
        !creating && permissions.getLineCosts ? lookup(read, 'sale.getLineCosts', { id: params.id }) : [],
        (permissions.collectDeposit || (orderPayments && permissions.recordOrderPayment)) &&
        permissions.listPaymentMethods
          ? lookup(read, 'sale.listPaymentMethods')
          : [],
      ])
    // The company's own partners are not its customers.
    const own = new Set(companies.map((row) => String(row.partnerId)))
    const partners = listed.filter((row) => !own.has(String(row.id)))
    const ownPartners = [...own].map((id) => ({ id }))
    const priceSteps = await priceStepsOf(read)
    const { date } = orderDates(read)
    const display = orderDisplay(read)
    // The page's aside, header links and loyalty steps: what the server page placed through
    // joints, which a client-rendered record cannot render, so the context names them.
    const may = creating ? {} : await mayFor(manifest.fills, COLLABORATION, (fn) => ctx.allows(fn, url, req))
    const collaboration = creating
      ? []
      : recordIslandsFor({ manifest }, COLLABORATION, (fn) => {
          const [module = '', name = ''] = fn.split('.')
          return may[module]?.[name] === true
        })
    const id = encodeURIComponent(String(record.id))
    const reports = await reportsOf(read)
    const productions = await orderProductions(read)
    const loyalty =
      !creating &&
      manifest.routes['/admin/loyalty/orders/{channel}/{id}'] &&
      (await ctx.allows('loyalty_sale.evaluateOrder', url, req))
        ? {
            label: translator('loyalty_backend.action.openOrderLoyalty'),
            href: `/admin/loyalty/orders/sale/${id}${localeQuery(url)}`,
          }
        : null
    const messages = Object.fromEntries(
      Object.entries(manifest.messages?.[lang] ?? {}).filter(([key]) =>
        MESSAGE_PREFIXES.some((prefix) => key.startsWith(prefix)),
      ),
    )
    const commercialLines = ((record.lines as Row[]) ?? []).filter(
      (line) => !line.displayType && line.comboBasePrice == null,
    )
    const comparableCosts =
      permissions.getLineCosts &&
      commercialLines.every((line) => lineCosts.some((cost) => cost.lineId === line.id)) &&
      lineCosts.every((cost) => cost.currency === record.currency && cost.margin != null)
    const marginTotal = comparableCosts
      ? lineCosts.reduce((sum, cost) => addDecimals(sum, cost.margin), '0')
      : null
    // Over the customer's credit limit, counting this quotation: a warning, never a block (D12).
    const credit =
      creating || record.state === 'cancel'
        ? null
        : await optionalRead<Row | null>(
            ctx,
            'sale.getCustomerCredit',
            { partnerId: record.partnerId, orderId: params.id },
            url,
            req,
            null,
          )
    // Tags name the order for the company's own use; they change on a confirmed order too (D15).
    const orderTags =
      creating || !permissions.getOrderTags
        ? null
        : await optionalRead<Row | null>(ctx, 'sale.getOrderTags', { id: params.id }, url, req, null)
    const held = ((orderTags?.tags as Row[] | undefined) ?? []).map((row) => ({ id: row.id, name: row.name }))
    const tagChoices = !creating && permissions.setOrderTags ? await lookup(read, 'sale.listTags') : []
    // Who sold it and with which team (D16): kept on a confirmed order too, outside its revision.
    const sales =
      creating || !permissions.getOrderSales
        ? null
        : await optionalRead<Row | null>(ctx, 'sale.getOrderSales', { id: params.id }, url, req, null)
    const picksSales = creating ? permissions.createOrder : permissions.setOrderSalesperson
    const people =
      picksSales && permissions.getTeamChoices
        ? (((await optionalRead<Row>(ctx, 'sale.getTeamChoices', {}, url, req, {})).salespeople as
            | Row[]
            | undefined) ?? [])
        : []
    const teamChoices = picksSales && permissions.listTeams ? await lookup(read, 'sale.listTeams') : []
    const history = await orderHistory(read)
    return json({
      data: {
        creditWarning: credit?.over
          ? creditSummary(
              translator,
              credit,
              String(partners.find((row) => row.id === record.partnerId)?.name ?? ''),
            ).orderMessage
          : null,
        saleWarningsOn:
          (await optionalRead<Row | null>(ctx, 'sale.getWarningSettings', {}, url, req, null))?.enabled ===
          true,
        draftId: randomUUID(),
        orderPayments,
        orderPaymentsError,
        paymentDate: dateBucket(new Date().toISOString(), 'day', read.timezone) ?? undefined,
        benefits: benefits && {
          ...benefits,
          // One line per reward in the words of the program list, for the dialogs and the applied table.
          rewardSummaries: Object.fromEntries(
            Object.entries((benefits.rewardTerms as Record<string, Row> | undefined) ?? {}).map(
              ([id, terms]) => [id, rewardSummary(translator, terms)],
            ),
          ),
        },
        costSummary: permissions.getLineCosts
          ? {
              margin: marginTotal,
              label:
                marginTotal == null
                  ? translator('sale_backend.cost.unknown')
                  : formatMoney(translator, marginTotal, record.currency),
              currency: record.currency,
            }
          : undefined,
        lineCosts: permissions.getLineCosts
          ? lineCosts.map((cost) => {
              const line = ((record.lines as Row[]) ?? []).find((row) => row.id === cost.lineId)
              return {
                ...cost,
                name: line?.name ?? cost.productId,
                unitName: line?.productUomName || cost.productUomId || '—',
                marginLabel: cost.margin == null ? null : formatMoney(translator, cost.margin, cost.currency),
                unitCostLabel:
                  cost.unitCost == null ? null : formatMoney(translator, cost.unitCost, cost.currency),
              }
            })
          : undefined,
        record: {
          ...record,
          display,
          moves: ((record.moves as Row[]) ?? []).map((row) => ({
            ...row,
            // Each move ships one line's goods: a combo delivers its items, one row each (P47).
            productName:
              ((record.lines as Row[]) ?? []).find((line) => line.id === row.saleLineId)?.name ??
              row.productId,
            pickingHref:
              permissions.viewPicking && row.pickingId
                ? `/admin/stock/transfers/${encodeURIComponent(String(row.pickingId))}?${reportQuery}`
                : null,
          })),
          deposits: ((record.deposits as Row[]) ?? []).map((row) => ({
            ...row,
            href: permissions.viewInvoice
              ? `/admin/accounting/entries/${encodeURIComponent(String(row.moveId))}?${reportQuery}`
              : null,
            amountLabel: formatMoney(translator, row.amount, row.currency ?? record.currency),
            unappliedLabel: formatMoney(translator, row.unapplied, row.currency ?? record.currency),
            dateLabel: date(row.date),
          })),
          invoices: ((record.invoices as Row[]) ?? []).map((row) => ({
            ...row,
            href: permissions.viewInvoice
              ? `/admin/accounting/customer-invoices/${encodeURIComponent(String(row.id))}?${reportQuery}`
              : null,
            amountTotalLabel: formatMoney(translator, row.amountTotal, row.currency ?? record.currency),
          })),
          lines: ((record.lines as Row[]) ?? []).map((row) => ({
            ...row,
            priceSteps: priceSteps.get(String(row.productId) + '|' + String(row.productUomId)),
            priceUnitLabel: formatMoney(translator, row.priceUnit, record.currency),
            priceSubtotalLabel: formatMoney(translator, row.priceSubtotal, record.currency),
          })),
          warehouseName: warehouses.find((row) => row.id === record.warehouseId)?.name ?? record.warehouseId,
          // K15 (#1428): a new quotation starts in the seller's one warehouse, or the company's only one;
          // whoever may work in several picks one.
          ...(creating && defaultWarehouseId(warehouses)
            ? { warehouseId: defaultWarehouseId(warehouses) }
            : {}),
          // A new quotation shows the company's default pricelist chosen (D14); the create command
          // leaves it to the server while it stays chosen, so a customer's own pricelist still wins (D11).
          ...(creating && defaultPricelistId(pricelists)
            ? { pricelistId: defaultPricelistId(pricelists) }
            : {}),
          pricelistName: pricelists.find((row) => row.id === record.pricelistId)?.name ?? '—',
          paymentTermName: terms.find((row) => row.id === record.paymentTermId)?.name ?? '—',
          partnerName: partners.find((row) => row.id === record.partnerId)?.name ?? record.partnerId,
          tagIds: held.map((row) => String(row.id)),
          tagNames: held.map((row) => String(row.name)).join(', ') || '—',
          userId: sales?.userId ?? null,
          userName: String(sales?.userName ?? '') || '—',
          teamId: sales?.teamId ?? null,
          teamName: String(sales?.teamName ?? '') || '—',
        },
        templateSections:
          !creating && manifest.modules.sale_template
            ? await lookup(read, 'sale_template.sectionChoices', { id: params.id })
            : [],
        matrices:
          !creating && permissions.listVariantMatrices
            ? await lookup(read, 'sale.listVariantMatrices', { id: params.id })
            : [],
        permissions,
        paymentTerms,
        collaboration,
        productions,
        reports,
        loyalty,
        history,
        choices: {
          partners,
          ownPartners,
          variants,
          warehouses,
          pricelists,
          terms,
          paymentMethods,
          taxes: taxes.map((tax: Row) => ({
            ...tax,
            priceInclude: creating
              ? tax.priceInclude
              : record.taxPriceMode === 'included' ||
                (record.taxPriceMode == null && tax.legacyPriceInclude === true),
          })),
          tags: [
            ...tagChoices.map((row) => ({ id: row.id, name: row.name })),
            ...held.filter((row) => !tagChoices.some((choice) => choice.id === row.id)),
          ],
          // The order keeps a salesperson who left and a team archived since; nobody else takes them on.
          salespeople: [
            ...people.map((row) => ({ id: row.id, name: row.name })),
            ...(sales?.userId && !people.some((row) => row.id === sales.userId)
              ? [{ id: sales.userId, name: sales.userName || sales.userId }]
              : []),
          ],
          teams: [
            ...teamChoices.map((row) => ({ id: row.id, name: row.name })),
            ...(sales?.teamId && !teamChoices.some((row) => row.id === sales.teamId)
              ? [{ id: sales.teamId, name: sales.teamName || sales.teamId }]
              : []),
          ],
        },
        lang,
      },
      messages: { ...messages, ...formIssueMessages(manifest, lang), ...USER_RECORD_LABELS[lang] },
    })
  }
