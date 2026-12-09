import type { Ctx, Row } from '@ketvietlab/ketjs'
import { ledgerOf } from '../account/ledger.ts'
import { minorText, moneyMinor } from '../account/money.ts'
import { companyCivilDate } from '../company/civil-date.ts'
import { createReturn } from './functions/returns.ts'
import {
  collectionSignature,
  collectionAmount,
  collectionRevision,
  fundOf,
  requireCollectionCustodian,
} from '../sale/collection/collections.ts'
import {
  collectionCommand,
  postCollectionEntry,
  refuseCollection as fail,
  reverseCollectionEntry,
} from '../sale/collection/ledger.ts'
import { ours } from './scope.ts'
import { stockJournalSetting } from './valuation.ts'
import { settleOrderCollections } from '../sale/collection/invoices.ts'

export const COD_MODES = ['carrier', 'advance', 'staff'] as const
export const carrierCodModes = (carrier: Row) =>
  Array.isArray(carrier.codModes) ? carrier.codModes.map(String) : ['carrier']

/** Transaction-level custody events shared by shipping transitions and a mode correction. */
export async function postShipmentCustody(ctx: Ctx, parcel: Row, state: string): Promise<Row> {
  const mode = String(parcel.codMode ?? 'carrier')
  if (!parcel.collectionFundId) {
    if (mode !== 'carrier') fail('fundId', 'fund')
    return {}
  }
  const fund = await fundOf(ctx, parcel.collectionFundId),
    { scale, currency } = await ledgerOf(ctx)
  const journal = (await ours(ctx, 'account.Journal', { id: fund.journalId }))[0]!
  const carrier = (await ours(ctx, 'stock.Carrier', { id: parcel.carrierId }))[0]!
  const setting = await stockJournalSetting(ctx)
  const cod = moneyMinor(parcel.cod, scale),
    advanced = mode === 'advance' ? collectionAmount(parcel.advanceAmount ?? parcel.cod, scale, true) : 0n
  if (advanced > cod) fail('advanceAmount', 'exceeds')
  const date = await companyCivilDate(ctx),
    base = `shipment:${String(parcel.id)}:${Number(parcel.revision)}`
  const result: Row = {},
    ref = String(parcel.trackingCode ?? parcel.name)
  if (state === 'shipping' && advanced > 0n) {
    result.advanceEntryId = await postCollectionEntry(
      ctx,
      { id: `${base}:advance`, journalId: fund.journalId, date, ref },
      [
        {
          amount: advanced,
          debit: journal.defaultAccountId,
          credit: fund.advanceAccountId,
          creditPartner: carrier.partnerId,
        },
      ],
    )
  }
  if (state === 'returned' && advanced > 0n) {
    result.refundEntryId = await postCollectionEntry(
      ctx,
      { id: `${base}:refund`, journalId: fund.journalId, date, ref },
      [
        {
          amount: advanced,
          debit: fund.advanceAccountId,
          credit: journal.defaultAccountId,
          debitPartner: carrier.partnerId,
        },
      ],
    )
  }
  if (state === 'delivered' && cod > 0n) {
    if (mode === 'staff') await requireCollectionCustodian(ctx, parcel.custodianId)
    if (mode !== 'staff' && cod > advanced && !setting?.carrierCodAccountId) fail('fundId', 'configuration')
    const pairs =
      mode === 'staff'
        ? [
            {
              amount: cod,
              debit: fund.employeeAccountId,
              credit: fund.receivableAccountId,
              debitPartner: parcel.custodianId,
              creditPartner: parcel.partnerId,
            },
          ]
        : [
            {
              amount: advanced,
              debit: fund.advanceAccountId,
              credit: fund.receivableAccountId,
              debitPartner: carrier.partnerId,
              creditPartner: parcel.partnerId,
            },
            {
              amount: cod - advanced,
              debit: setting?.carrierCodAccountId,
              credit: fund.receivableAccountId,
              debitPartner: carrier.partnerId,
              creditPartner: parcel.partnerId,
            },
          ].filter((pair) => pair.amount > 0n)
    result.codEntryId = await postCollectionEntry(
      ctx,
      { id: `${base}:cod`, journalId: fund.journalId, date, ref },
      pairs,
    )
    if (parcel.saleOrderId) {
      result.collectionId = `${base}:collection`
      await ctx.db.insert('sale.Collection', {
        id: result.collectionId,
        orderId: parcel.saleOrderId,
        fundId: fund.id,
        method: mode === 'staff' ? 'employee' : mode,
        state: mode === 'staff' ? 'held' : 'received',
        amount: minorText(cod, scale),
        confirmedAmount: minorText(cod, scale),
        handedAmount: '0',
        currency,
        custodianId: mode === 'staff' ? parcel.custodianId : null,
        shipmentId: parcel.id,
        moveId: result.codEntryId,
        date,
        reference: ref,
        actorId: ctx.actor ?? null,
        createdAt: new Date().toISOString(),
        revision: 0,
        signature: base,
      })
      await settleOrderCollections(ctx, parcel.saleOrderId)
    }
  }
  return result
}

/** Internal composition may reuse a transaction that already holds the collection gate.
 * This option is deliberately separate from the public command input. */
export async function changeShipmentCodModeHandler(
  ctx: Ctx,
  args: Row,
  options: { inTransaction?: boolean } = {},
) {
  const change = async (tx: Ctx) => {
    const parcel = (await ours(tx, 'stock.Shipment', { id: args.id }))[0]
    if (!parcel || parcel.state === 'cancel') fail('id', 'missing')
    // #2338: an open lost or damaged claim keeps the advance where it is until the claim is settled.
    if (parcel!.claimId) fail('codMode', 'claimOpen')
    const carrier = (await ours(tx, 'stock.Carrier', { id: parcel!.carrierId }))[0]!
    const mode = String(args.codMode)
    if (!carrierCodModes(carrier).includes(mode) || !COD_MODES.includes(mode as (typeof COD_MODES)[number]))
      fail('codMode', 'method')
    const fund = await fundOf(tx, args.fundId ?? parcel!.collectionFundId)
    const amount = mode === 'advance' ? String(args.advanceAmount ?? parcel!.cod) : '0'
    const custodianId = mode === 'staff' ? (args.custodianId ?? parcel!.custodianId) : null
    if (mode === 'staff') {
      await requireCollectionCustodian(tx, custodianId)
    }
    if (
      parcel!.codMode === mode &&
      parcel!.collectionFundId === fund.id &&
      String(parcel!.advanceAmount ?? '0') === amount &&
      (parcel!.custodianId ?? null) === custodianId
    )
      return { ok: true, id: parcel!.id, duplicate: true }
    collectionRevision(parcel!, args)
    if (
      (await ours(tx, 'stock.DeliveryStatementLine', { shipmentId: parcel!.id })).some(
        (line) => line.openShipmentId,
      )
    )
      fail('codMode', 'statementBlocked')
    const oldCollection = parcel!.collectionId
      ? (await ours(tx, 'sale.Collection', { id: parcel!.collectionId }))[0]
      : null
    if (
      oldCollection &&
      (moneyMinor(oldCollection.handedAmount, (await ledgerOf(tx)).scale) > 0n ||
        oldCollection.paymentId ||
        [
          ...(await ours(tx, 'sale.CollectionHandin', {
            fundId: oldCollection.fundId,
            custodianId: oldCollection.custodianId,
            state: 'submitted',
          })),
          ...(await ours(tx, 'sale.CollectionHandin', {
            fundId: oldCollection.fundId,
            custodianId: oldCollection.custodianId,
            state: 'received',
          })),
        ].some((row) => (row.allocations as Row[]).some((item) => item.collectionId === oldCollection.id)))
    )
      fail('codMode', 'handinBlocked')
    const date = await companyCivilDate(tx),
      history = [...((parcel!.codCorrections as Row[] | null) ?? [])]
    for (const field of ['codEntryId', 'refundEntryId', 'advanceEntryId'])
      if (parcel![field]) {
        const reversalId = await reverseCollectionEntry(
          tx,
          parcel![field],
          `cod-correction:${String(parcel!.id)}:${Number(parcel!.revision)}:${field}`,
          date,
          String(args.reason ?? `COD ${mode}`),
        )
        history.push({
          originalId: parcel![field],
          reversalId,
          from: parcel!.codMode ?? 'carrier',
          to: mode,
          actorId: tx.actor ?? null,
          date,
        })
      }
    if (oldCollection)
      await tx.db.update(
        'sale.Collection',
        { id: oldCollection.id },
        { state: 'withdrawn', reason: 'COD correction', revision: Number(oldCollection.revision) + 1 },
      )
    const { scale } = await ledgerOf(tx)
    const advanced = collectionAmount(amount, scale, true),
      cod = moneyMinor(parcel!.cod, scale)
    if (advanced > cod) fail('advanceAmount', 'exceeds')
    const residual = mode === 'staff' ? 0n : cod - advanced
    const rate = moneyMinor(carrier.codFeeRate, 2)
    const next: Row = {
      ...parcel!,
      codMode: mode,
      collectionFundId: fund.id,
      custodianId,
      advanceAmount: amount,
      codEntryId: null,
      advanceEntryId: null,
      refundEntryId: null,
      collectionId: null,
      codCorrections: history,
      codFee: minorText(parcel!.state === 'returned' ? 0n : (residual * rate + 5000n) / 10000n, scale),
    }
    if (parcel!.handedDate) Object.assign(next, await postShipmentCustody(tx, next, 'shipping'))
    if (['delivered', 'returned'].includes(String(parcel!.state)))
      Object.assign(next, await postShipmentCustody(tx, next, String(parcel!.state)))
    next.revision = Number(parcel!.revision) + 1
    delete next.companyId
    delete next.branchId
    await tx.db.update('stock.Shipment', { id: parcel!.id }, next)
    return { ok: true, id: parcel!.id, revision: next.revision }
  }
  return options.inTransaction ? change(ctx) : collectionCommand(ctx, change)
}

export async function payShipmentFreightHandler(ctx: Ctx, args: Row) {
  return collectionCommand(ctx, async (tx) => {
    const parcel = (await ours(tx, 'stock.Shipment', { id: args.id }))[0]
    if (!parcel || !['booked', 'shipping', 'failed', 'returned', 'delivered'].includes(String(parcel.state)))
      fail('id', 'shipment')
    const entries = (parcel!.freightEntryIds as Row[] | null) ?? [],
      signature = collectionSignature(args)
    const prior = entries.find((row) => row.requestId === args.requestId)
    if (prior) {
      if (prior.signature !== signature) fail('requestId', 'reused')
      return { ok: true, id: parcel!.id, duplicate: true }
    }
    collectionRevision(parcel!, args)
    if (
      (await ours(tx, 'stock.DeliveryStatementLine', { shipmentId: parcel!.id })).some(
        (row) => row.openShipmentId,
      )
    )
      fail('id', 'statementBlocked')
    const fund = await fundOf(tx, parcel!.collectionFundId),
      setting = await stockJournalSetting(tx)
    if (!setting?.deliveryFeeAccountId) fail('id', 'configuration')
    const { scale } = await ledgerOf(tx),
      amount = collectionAmount(args.amount, scale),
      paid = moneyMinor(parcel!.freightPaid ?? '0', scale)
    const returnFee = collectionAmount(args.returnFee ?? '0', scale, true)
    if (returnFee > 0n && (parcel!.state !== 'returned' || !String(args.reason ?? '').trim()))
      fail('reason', 'reason')
    const shippingFee = moneyMinor(parcel!.shippingFee, scale) + returnFee
    if (amount + paid > shippingFee) fail('amount', 'exceeds')
    const cash = (await ours(tx, 'account.Journal', { id: fund.journalId }))[0]!
    const moveId = await postCollectionEntry(
      tx,
      {
        id: `shipment-freight:${String(args.requestId)}`,
        journalId: fund.journalId,
        date: await companyCivilDate(tx),
        ref: String(parcel!.name),
      },
      [{ amount, debit: setting!.deliveryFeeAccountId, credit: cash.defaultAccountId }],
    )
    await tx.db.update(
      'stock.Shipment',
      { id: parcel!.id },
      {
        shippingFee: minorText(shippingFee, scale),
        freightPaid: minorText(paid + amount, scale),
        freightEntryIds: [...entries, { requestId: args.requestId, moveId, amount: args.amount, signature }],
        revision: Number(parcel!.revision) + 1,
      },
    )
    return { ok: true, id: parcel!.id, moveId }
  })
}

export async function partialDeliveryHandler(ctx: Ctx, args: Row) {
  return collectionCommand(ctx, async (tx) => {
    const parcel = (await ours(tx, 'stock.Shipment', { id: args.id }))[0],
      signature = collectionSignature(args)
    if (parcel?.partialSignature === signature) return { ok: true, id: parcel.id, duplicate: true }
    if (parcel?.state !== 'shipping') fail('id', 'shipment')
    if (parcel!.claimId) fail('id', 'claimOpen')
    collectionRevision(parcel!, args)
    const fund = await fundOf(tx, parcel!.collectionFundId),
      { scale } = await ledgerOf(tx)
    if (!String(args.reason ?? '').trim()) fail('reason', 'reason')
    const cod = collectionAmount(args.amount, scale, true),
      originalCod = moneyMinor(parcel!.cod, scale)
    if (cod >= originalCod) fail('amount', 'exceeds')
    if (!Array.isArray(args.lines) || !args.lines.length) fail('lines', 'allocation')
    const back = (await createReturn(
      tx,
      { id: parcel!.pickingId, returnId: `${String(parcel!.id)}:partial-return`, lines: args.lines },
      { inTransaction: true },
    )) as Row
    if (back.ok !== true) fail('lines', 'allocation')
    const advanced = parcel!.codMode === 'advance' ? moneyMinor(parcel!.advanceAmount, scale) : 0n
    const retained = advanced < cod ? advanced : cod,
      refund = advanced - retained
    const next: Row = { ...parcel!, cod: minorText(cod, scale), advanceAmount: minorText(retained, scale) }
    if (refund > 0n) {
      const cash = (await ours(tx, 'account.Journal', { id: fund.journalId }))[0]!,
        carrier = (await ours(tx, 'stock.Carrier', { id: parcel!.carrierId }))[0]!
      next.refundEntryId = await postCollectionEntry(
        tx,
        {
          id: `shipment-partial-refund:${String(parcel!.id)}`,
          journalId: fund.journalId,
          date: await companyCivilDate(tx),
          ref: String(args.reason),
        },
        [
          {
            amount: refund,
            debit: fund.advanceAccountId,
            credit: cash.defaultAccountId,
            debitPartner: carrier.partnerId,
          },
        ],
      )
    }
    Object.assign(next, await postShipmentCustody(tx, next, 'delivered'))
    const carrier = (await ours(tx, 'stock.Carrier', { id: parcel!.carrierId }))[0]!,
      residual = parcel!.codMode === 'staff' ? 0n : cod - retained
    next.codFee = minorText((residual * moneyMinor(carrier.codFeeRate, 2) + 5000n) / 10000n, scale)
    Object.assign(next, {
      state: 'delivered',
      deliveredDate: await companyCivilDate(tx),
      returnPickingId: back.id,
      partialReason: String(args.reason),
      partialSignature: signature,
      revision: Number(parcel!.revision) + 1,
    })
    delete next.companyId
    delete next.branchId
    await tx.db.update('stock.Shipment', { id: parcel!.id }, next)
    return { ok: true, id: parcel!.id, returnId: back.id }
  })
}
