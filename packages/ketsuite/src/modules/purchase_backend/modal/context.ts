import { formatMoney, formatDateTime } from '../../../ui/format.ts'
import { timezoneOf } from '../../backend/screen.ts'
import { randomUUID } from 'node:crypto'
import { json, text } from '@ketvietlab/ketjs'
import type { Route, Row, ServeContext } from '@ketvietlab/ketjs'
import { optionalRead } from '../../backend/optional-read.ts'
import { USER_RECORD_LABELS } from '../../user/modal-labels.ts'

/** Read through public functions so live company, branch and grant checks remain authoritative. */
export const purchaseOrderContext =
  (ctx: ServeContext): Route =>
  async (url, req, params) => {
    if (req.method !== 'GET') return text('GET', { status: 405 })
    const creating = params.id === 'new'
    if (!(await ctx.allows(creating ? 'purchase.createOrder' : 'purchase.getOrder', url, req)))
      return text('Forbidden', { status: 403 })
    const record = creating
      ? { id: '', name: '', state: 'draft', lines: [], pickings: [], bills: [] }
      : ((await ctx.call('purchase.getOrder', { id: params.id }, url, req)) as Row | null)
    if (!record) return text('Not found', { status: 404 })
    const names = [
      'createOrder',
      'addLine',
      'updateLine',
      'removeLine',
      'saveLines',
      'sendRfq',
      'confirmOrder',
      'approveOrder',
      'finalApproveOrder',
      'resetToDraft',
      'syncReceipts',
      'receiveOrderReceipt',
      'lockOrder',
      'cancelOrder',
      'createVendorBill',
    ]
    const permissions = Object.fromEntries(
      await Promise.all(names.map(async (name) => [name, await ctx.allows(`purchase.${name}`, url, req)])),
    )
    const lookup = (fn: string, input: Record<string, unknown> = {}) =>
      optionalRead<Row[]>(ctx, fn, input, url, req, [])
    const [partners, purchasable, units, pickingTypes, journals, accounts, taxes] = await Promise.all([
      lookup('partner.listPartners', { limit: 200 }),
      // The line grid opens with these; it searches the rest of the catalogue as the reader types.
      permissions.addLine ? lookup('product.listVariants', { purchaseOk: true, limit: 200 }) : [],
      // Saved lines name their unit in the grid too.
      permissions.addLine || permissions.saveLines ? lookup('uom.listUnits') : [],
      creating ? lookup('stock.listPickingTypes') : [],
      permissions.createVendorBill ? lookup('account.listJournals', { type: 'purchase' }) : [],
      permissions.createVendorBill ? lookup('account.listAccounts') : [],
      permissions.addLine || permissions.updateLine
        ? lookup('account.listTaxes', { typeTaxUse: 'purchase' })
        : [],
    ])
    // A variant reads by its full name (the product's and its values), its code at the end; it
    // carries the product's own unit, which a new line takes.
    const variants = purchasable.map((variant) => ({
      ...variant,
      name: `${String(variant.displayName ?? variant.templateName)}${variant.defaultCode ? ` · ${variant.defaultCode}` : ''}`,
    }))
    const lang = ctx.localeOf(url, req) === 'en' ? 'en' : 'vi'
    const timezone = await timezoneOf(ctx, url, req)
    const translator = ctx.translate(lang)
    const date = (value: unknown) =>
      value && !Number.isNaN(Date.parse(String(value)))
        ? formatDateTime(lang, new Date(String(value)), { dateStyle: 'medium', timeZone: timezone })
        : '—'
    const display = {
      dateOrder: date(record.dateOrder),
      datePlanned: date(record.datePlanned),
      validityDate: date(record.validityDate),
      amountTotal: formatMoney(translator, record.amountTotal, record.currency),
    }
    const receipts = pickingTypes.filter((row) => row.code === 'incoming' && row.active !== false)
    const manifest = await ctx.live(req)
    const messages = Object.fromEntries(
      Object.entries(manifest.messages?.[lang] ?? {}).filter(
        ([key]) => key.startsWith('purchase_backend.') || key.startsWith('purchase.'),
      ),
    )
    return json({
      data: {
        draftId: randomUUID(),
        record: {
          ...record,
          display,
          lines: ((record.lines as Row[]) ?? []).map((row) => ({
            ...row,
            priceUnitLabel: formatMoney(translator, row.priceUnit, record.currency),
          })),
          partnerName: partners.find((row) => row.id === record.partnerId)?.name ?? record.partnerId,
          // T-27: a new order receives through the company's only receipt type, as a quotation starts in
          // its only warehouse; whoever has several picks one.
          ...(creating && receipts.length === 1 ? { pickingTypeId: receipts[0]!.id } : {}),
        },
        permissions,
        choices: {
          partners,
          variants,
          units,
          pickingTypes: receipts,
          journals,
          accounts,
          taxes: taxes.map((tax: Row) => ({
            ...tax,
            priceInclude: creating
              ? tax.priceInclude
              : record.taxPriceMode === 'included' ||
                (record.taxPriceMode == null && tax.legacyPriceInclude === true),
          })),
        },
        lang,
      },
      messages: { ...messages, ...USER_RECORD_LABELS[lang] },
    })
  }
