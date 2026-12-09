import { releaseCollectionBankReconciliation, saveCollectionBankReconciliation } from './bank.ts'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { ledgerOf } from '../../account/ledger.ts'
import { minorText, moneyMinor } from '../../account/money.ts'
import { companyCivilDate } from '../../company/civil-date.ts'
import { companyKey, ours } from '../shared/scope.ts'
import { settleOrderCollections } from './invoices.ts'
import {
  collectionCommand,
  postCollectionEntry,
  refuseCollection as fail,
  reverseCollectionEntry,
} from './ledger.ts'

const now = () => new Date().toISOString()
const text = (value: unknown) => String(value ?? '').trim()
export const collectionSignature = (args: Row) =>
  JSON.stringify(
    Object.fromEntries(
      Object.entries(args)
        .filter(([key]) => key !== 'expectedRevision')
        .sort(([a], [b]) => a.localeCompare(b)),
    ),
  )
export const canUseFund = (ctx: Ctx, fund: Row) =>
  !ctx.scope.branches || ctx.scope.branches.includes(String(fund.branchId))
export async function fundOf(ctx: Ctx, id: unknown): Promise<Row> {
  const fund = (await ours(ctx, 'sale.BranchFund', { id }))[0]
  if (!fund || fund.active === false || !canUseFund(ctx, fund)) fail('fundId', 'fund')
  return fund!
}
export async function collectionOf(ctx: Ctx, id: unknown): Promise<Row> {
  const row = (await ours(ctx, 'sale.Collection', { id }))[0]
  if (!row) fail('id', 'missing')
  await fundOf(ctx, row!.fundId)
  return row!
}
export async function requireCollectionCustodian(ctx: Ctx, partnerId: unknown) {
  const members = new Set(
    (await ctx.db.select('user.Membership', { companyId: ctx.scope.company })).map((row) => row.userId),
  )
  const people = await ctx.db.select('user.User', { partnerId })
  if (!people.some((person) => person.active !== false && members.has(person.id)))
    fail('custodianId', 'custodian')
}
export function collectionAmount(value: unknown, scale: number, allowZero = false): bigint {
  try {
    const amount = moneyMinor(value, scale)
    if (amount < 0n || (!allowZero && amount === 0n)) fail('amount', 'amount')
    return amount
  } catch {
    return fail('amount', 'amount')
  }
}
export async function collectionDay(ctx: Ctx, value: unknown): Promise<string> {
  const day = text(value) || (await companyCivilDate(ctx))
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    Number.isNaN(Date.parse(day)) ||
    new Date(day).toISOString().slice(0, 10) !== day
  )
    fail('date', 'date')
  return day
}
export function collectionRevision(row: Row, args: Row) {
  if (Number(args.expectedRevision) !== Number(row.revision)) fail('expectedRevision', 'changed')
}
async function retry(ctx: Ctx, model: string, args: Row): Promise<Row | undefined> {
  const row = (await ours(ctx, model, { id: args.id }))[0]
  if (row && row.signature !== collectionSignature(args)) fail('id', 'reused')
  return row
}
async function bankOf(ctx: Ctx, id: unknown): Promise<Row> {
  const bank = (await ours(ctx, 'account.BankAccount', { id }))[0]
  const { currency } = await ledgerOf(ctx)
  if (!bank || bank.active === false || bank.currency !== currency) fail('bankAccountId', 'bank')
  const journal = (await ours(ctx, 'account.Journal', { id: bank!.journalId }))[0]
  if (!journal || journal.active === false || journal.type !== 'bank') fail('bankAccountId', 'bank')
  return bank!
}

export async function saveBranchFundHandler(ctx: Ctx, args: Row) {
  return collectionCommand(ctx, async (tx) => {
    const branch = (
      await tx.db.select('company.Branch', { id: args.branchId, companyId: tx.scope.company })
    )[0]
    if (!branch || branch.active === false || !canUseFund(tx, { branchId: branch.id }))
      fail('branchId', 'fund')
    const id = companyKey(tx, 'fund', String(args.branchId))
    const old = (await ours(tx, 'sale.BranchFund', { id }))[0]
    if (old) collectionRevision(old, args)
    const journal = (await ours(tx, 'account.Journal', { id: args.journalId }))[0]
    if (journal?.type !== 'cash' || journal.active === false || !journal.defaultAccountId)
      fail('journalId', 'configuration')
    const another = (await ours(tx, 'sale.BranchFund', { journalId: args.journalId })).find(
      (row) => row.id !== id,
    )
    if (another) fail('journalId', 'configuration')
    for (const other of await ours(tx, 'sale.BranchFund'))
      if (other.id !== id) {
        const used = (await ours(tx, 'account.Journal', { id: other.journalId }))[0]
        if (used?.defaultAccountId === journal!.defaultAccountId) fail('journalId', 'configuration')
      }
    if (
      new Set([
        journal!.defaultAccountId,
        args.receivableAccountId,
        args.employeeAccountId,
        args.advanceAccountId,
        args.transitAccountId,
      ]).size !== 5
    )
      fail('journalId', 'configuration')
    for (const field of [
      'receivableAccountId',
      'employeeAccountId',
      'advanceAccountId',
      'transitAccountId',
    ]) {
      const account = (await ours(tx, 'account.Account', { id: args[field] }))[0]
      if (
        !account ||
        account.active === false ||
        (field === 'receivableAccountId' && account.accountType !== 'asset_receivable')
      )
        fail(field, 'configuration')
    }
    if (
      args.differenceAccountId &&
      !(await ours(tx, 'account.Account', { id: args.differenceAccountId })).some(
        (row) => row.active !== false && row.id !== journal!.defaultAccountId,
      )
    )
      fail('differenceAccountId', 'configuration')
    // Once custody exists, changing accounts would strand its ledger. Limits remain editable.
    if (
      old &&
      ((await ours(tx, 'sale.Collection', { fundId: id })).length ||
        (await ours(tx, 'sale.FundTransfer', { fundId: id })).length ||
        (await ours(tx, 'stock.Shipment', { collectionFundId: id })).length ||
        (await ours(tx, 'account.Move', { journalId: old.journalId })).length) &&
      ['journalId', 'receivableAccountId', 'employeeAccountId', 'advanceAccountId', 'transitAccountId'].some(
        (key) => old[key] !== args[key],
      )
    )
      fail('journalId', 'fundInUse')
    const { scale } = await ledgerOf(tx)
    const row = {
      id,
      branchId: branch!.id,
      name: text(args.name) || String(branch!.name),
      journalId: args.journalId,
      receivableAccountId: args.receivableAccountId,
      employeeAccountId: args.employeeAccountId,
      advanceAccountId: args.advanceAccountId,
      transitAccountId: args.transitAccountId,
      differenceAccountId: args.differenceAccountId ?? old?.differenceAccountId ?? null,
      cashLimit: minorText(collectionAmount(args.cashLimit, scale, true), scale),
      differenceLimit: minorText(collectionAmount(args.differenceLimit, scale, true), scale),
      active: true,
      revision: Number(old?.revision ?? 0) + 1,
    }
    if (old) await tx.db.update('sale.BranchFund', { id }, row)
    else await tx.db.insert('sale.BranchFund', row)
    const endpoint = {
      id: `${id}:cash`,
      name: row.name,
      journalId: journal!.id,
      liquidityAccountId: journal!.defaultAccountId,
      clearingAccountId: row.transitAccountId,
      suspenseAccountId: row.employeeAccountId,
      currency: (await ledgerOf(tx)).currency,
      active: true,
    }
    if ((await ours(tx, 'account.BankAccount', { id: endpoint.id }))[0])
      await tx.db.update('account.BankAccount', { id: endpoint.id }, endpoint)
    else await tx.db.insert('account.BankAccount', endpoint)
    return { ok: true, id, revision: row.revision }
  })
}
export async function saveCollectionPolicyHandler(ctx: Ctx, args: Row) {
  return collectionCommand(ctx, async (tx) => {
    if (!['carrier', 'advance', 'staff'].includes(String(args.codMode))) fail('codMode', 'method')
    const id = companyKey(tx, 'collection-policy'),
      current = (await ours(tx, 'sale.CollectionPolicy', { id }))[0]
    if (current) collectionRevision(current, args)
    const row = { id, codMode: args.codMode, revision: Number(current?.revision ?? 0) + 1 }
    if (current) await tx.db.update('sale.CollectionPolicy', { id }, row)
    else await tx.db.insert('sale.CollectionPolicy', row)
    return { ok: true, ...row }
  })
}

/** Collected includes employee custody; bank promises remain pending until an actual statement match. */
export async function collectionTotals(ctx: Ctx, order: Row, excludeShipments = false) {
  const { scale } = await ledgerOf(ctx)
  let received = 0n,
    pending = 0n
  const rows = await ours(ctx, 'sale.Collection', { orderId: order.id })
  const linked = new Set(rows.map((row) => row.paymentId).filter(Boolean))
  const matchedMoves = new Set(
    (await ours(ctx, 'sale.CollectionBankMatch'))
      .filter((match) => rows.some((row) => row.id === match.collectionId))
      .map((match) => match.moveId),
  )
  for (const row of rows) {
    if (['withdrawn', 'rejected'].includes(String(row.state)) || (excludeShipments && row.shipmentId))
      continue
    const amount = moneyMinor(row.amount, scale),
      confirmed = moneyMinor(row.confirmedAmount, scale)
    received += confirmed
    pending += amount - confirmed
  }
  for (const link of await ours(ctx, 'sale.OrderDeposit', { orderId: order.id })) {
    if (linked.has(link.paymentId)) continue
    const payment = (await ours(ctx, 'account.Payment', { id: link.paymentId }))[0]
    // Bank-matched collections have one payment per allocation, counted in confirmedAmount above.
    if (payment && payment.state !== 'reversed' && !matchedMoves.has(payment.moveId))
      received += moneyMinor(payment.amount, scale)
  }
  if (!excludeShipments)
    for (const parcel of await ours(ctx, 'stock.Shipment', { saleOrderId: order.id, state: 'delivered' })) {
      if (parcel.collectionId || !parcel.codEntryId) continue
      const move = (await ours(ctx, 'account.Move', { id: parcel.codEntryId }))[0]
      if (move?.state === 'posted' && !move.reversedById) received += moneyMinor(parcel.cod, scale)
    }
  const total = moneyMinor(order.amountTotal, scale),
    remaining = total - received - pending
  return {
    received: minorText(received, scale),
    pending: minorText(pending, scale),
    remaining: minorText(remaining > 0n ? remaining : 0n, scale),
    currency: order.currency,
  }
}

/** Make the receipt available to the existing order-deposit/invoice reconciliation workflow. */
async function receipt(
  ctx: Ctx,
  row: Row,
  fund: Row,
  amount: bigint,
  debit: unknown,
  debitPartner: unknown,
  suffix = '',
) {
  const { scale, currency } = await ledgerOf(ctx)
  const order = (await ours(ctx, 'sale.Order', { id: row.orderId }))[0]!
  const id = `collection:${String(row.id)}${suffix}`,
    moveId = `${id}:move`
  await postCollectionEntry(
    ctx,
    {
      id: moveId,
      journalId: row.journalId ?? fund.journalId,
      date: String(row.date),
      ref: String(order.name),
    },
    [{ amount, debit, credit: fund.receivableAccountId, debitPartner, creditPartner: order.partnerId }],
  )
  // The deposit contract names the receivable line "counterpart".
  // postCollectionEntry owns that stable name for a single-pair receipt.
  await ctx.db.insert('account.Payment', {
    id,
    name: id,
    paymentType: 'inbound',
    partnerType: 'customer',
    partnerId: order.partnerId,
    journalId: row.journalId ?? fund.journalId,
    destinationAccountId: fund.receivableAccountId,
    amount: minorText(amount, scale),
    date: `${String(row.date)}T12:00:00.000Z`,
    accountingDate: row.date,
    documentDate: row.date,
    memo: row.memo ?? null,
    paymentReference: row.reference ?? null,
    settlementKind: row.method === 'employee' ? 'custody' : 'liquidity',
    state: 'posted',
    currency,
    moveId,
  })
  await ctx.db.insert('sale.OrderDeposit', { id, orderId: order.id, paymentId: id, createdAt: now() })
  await settleOrderCollections(ctx, order.id)
  return { paymentId: id, moveId }
}

export async function collectOrderPaymentHandler(ctx: Ctx, args: Row) {
  return collectionCommand(ctx, async (tx) => {
    const fund = await fundOf(tx, args.fundId)
    const duplicate = await retry(tx, 'sale.Collection', args)
    if (duplicate) return { ok: true, id: duplicate.id, duplicate: true }
    const order = (await ours(tx, 'sale.Order', { id: args.orderId }))[0]
    if (
      !order ||
      !['sent', 'sale'].includes(String(order.state)) ||
      (order.orderAuthority && order.orderAuthority !== 'local')
    )
      fail('orderId', 'order')
    const { scale, currency } = await ledgerOf(tx)
    const amount = collectionAmount(args.amount, scale)
    if (amount > moneyMinor((await collectionTotals(tx, order!)).remaining, scale)) fail('amount', 'exceeds')
    const method = String(args.method)
    if (!['cash', 'employee', 'bank'].includes(method)) fail('method', 'method')
    if (method === 'employee') {
      await requireCollectionCustodian(tx, args.custodianId)
    }
    const date = await collectionDay(tx, args.date)
    if (method === 'bank') {
      await bankOf(tx, args.bankAccountId)
      const existing = (
        await ours(tx, 'sale.Collection', {
          orderId: args.orderId,
          method: 'bank',
          date,
          bankAccountId: args.bankAccountId,
        })
      ).some(
        (row) =>
          !['withdrawn', 'rejected'].includes(String(row.state)) &&
          moneyMinor(row.amount, scale) === amount &&
          text(row.reference) === text(args.reference),
      )
      if (existing) fail('amount', 'duplicateBank')
    }
    const openParcels = (await ours(tx, 'stock.Shipment', { saleOrderId: order!.id })).filter(
      (parcel) =>
        ['draft', 'booked', 'shipping', 'failed'].includes(String(parcel.state)) &&
        moneyMinor(parcel.cod, scale) > 0n,
    )
    const bankShipment = args.bankShipmentId
      ? openParcels.find((parcel) => parcel.id === args.bankShipmentId)
      : openParcels.length === 1
        ? openParcels[0]
        : undefined
    if (args.bankShipmentId && !bankShipment) fail('bankShipmentId', 'shipment')
    // A parcel under a lost or damaged claim (#2338) is frozen: a transfer never rewrites its COD.
    if (bankShipment?.claimId) fail('bankShipmentId', 'claimOpen')
    if (bankShipment?.collectionFundId && bankShipment.collectionFundId !== fund.id)
      fail('bankShipmentId', 'shipment')
    if (bankShipment?.advanceEntryId) fail('bankShipmentId', 'settled')
    const codReduction = bankShipment
      ? amount < moneyMinor(bankShipment.cod, scale)
        ? amount
        : moneyMinor(bankShipment.cod, scale)
      : 0n
    const reservedCod =
      openParcels.reduce((sum, parcel) => sum + moneyMinor(parcel.cod, scale), 0n) - codReduction
    if (reservedCod > moneyMinor((await collectionTotals(tx, order!)).remaining, scale) - amount)
      fail('bankShipmentId', 'shipment')
    const journal = (await ours(tx, 'account.Journal', { id: fund.journalId }))[0]!
    const row: Row = {
      id: args.id,
      orderId: order!.id,
      fundId: fund.id,
      method,
      amount: minorText(amount, scale),
      confirmedAmount: minorText(method === 'bank' ? 0n : amount, scale),
      handedAmount: minorText(0n, scale),
      currency,
      state: method === 'bank' ? 'pending' : method === 'employee' ? 'held' : 'received',
      custodianId: method === 'employee' ? args.custodianId : null,
      bankAccountId: method === 'bank' ? args.bankAccountId : null,
      bankShipmentId: bankShipment?.id ?? null,
      codReduction: bankShipment ? minorText(codReduction, scale) : null,
      reference: text(args.reference) || null,
      proof: text(args.proof) || null,
      memo: text(args.memo) || null,
      date,
      reason: null,
      actorId: tx.actor ?? null,
      createdAt: now(),
      revision: 0,
      signature: collectionSignature(args),
    }
    if (method !== 'bank')
      Object.assign(
        row,
        await receipt(
          tx,
          row,
          fund,
          amount,
          method === 'cash' ? journal.defaultAccountId : fund.employeeAccountId,
          method === 'employee' ? args.custodianId : null,
        ),
      )
    await tx.db.insert('sale.Collection', row)
    if (bankShipment) {
      const cod = moneyMinor(bankShipment.cod, scale) - codReduction
      const carrier = (await ours(tx, 'stock.Carrier', { id: bankShipment.carrierId }))[0]!
      await tx.db.update(
        'stock.Shipment',
        { id: bankShipment.id },
        {
          cod: minorText(cod, scale),
          codFee: minorText(
            bankShipment.codMode === 'staff'
              ? 0n
              : (cod * moneyMinor(carrier.codFeeRate, 2) + 5000n) / 10000n,
            scale,
          ),
          revision: Number(bankShipment.revision) + 1,
        },
      )
    }
    return { ok: true, id: row.id, totals: await collectionTotals(tx, order!) }
  })
}

/** Keep an open parcel aligned with the amount reserved by a direct collection. */
async function resizeCollectionCod(tx: Ctx, row: Row, amount: bigint) {
  if (!row.bankShipmentId) return row.codReduction
  const parcel = (await ours(tx, 'stock.Shipment', { id: row.bankShipmentId }))[0]
  if (!parcel || !['draft', 'booked', 'shipping', 'failed'].includes(String(parcel.state)))
    return row.codReduction
  const { scale } = await ledgerOf(tx)
  const previous = moneyMinor(row.codReduction, scale)
  const available = moneyMinor(parcel.cod, scale) + previous
  const reduction = amount < available ? amount : available
  if (reduction === previous) return row.codReduction
  if (parcel.advanceEntryId) fail('id', 'settled')
  if (parcel.claimId) fail('id', 'claimOpen')
  const cod = available - reduction
  const carrier = (await ours(tx, 'stock.Carrier', { id: parcel.carrierId }))[0]!
  await tx.db.update(
    'stock.Shipment',
    { id: parcel.id },
    {
      cod: minorText(cod, scale),
      codFee: minorText(
        parcel.codMode === 'staff' ? 0n : (cod * moneyMinor(carrier.codFeeRate, 2) + 5000n) / 10000n,
        scale,
      ),
      revision: Number(parcel.revision) + 1,
    },
  )
  return minorText(reduction, scale)
}

export async function withdrawCollectionHandler(ctx: Ctx, args: Row) {
  return collectionCommand(ctx, async (tx) => {
    const row = await collectionOf(tx, args.id)
    collectionRevision(row, args)
    if (row.state !== 'pending' || moneyMinor(row.confirmedAmount, (await ledgerOf(tx)).scale) !== 0n)
      fail('id', 'settled')
    if (!text(args.reason)) fail('reason', 'reason')
    await resizeCollectionCod(tx, row, 0n)
    await tx.db.update(
      'sale.Collection',
      { id: row.id },
      {
        state: args.reject === true ? 'rejected' : 'withdrawn',
        reason: text(args.reason),
        revision: Number(row.revision) + 1,
      },
    )
    return { ok: true, id: row.id }
  })
}

export async function matchCollectionsHandler(ctx: Ctx, args: Row) {
  return collectionCommand(ctx, async (tx) => {
    const old = (await ours(tx, 'account.BankReconciliation', { transactionId: args.transactionId }))[0]
    const signature = collectionSignature(args)
    if (old && old.state !== 'reversed') {
      if (
        (old.id === args.id || (old.before as Row)?.requestId === args.id) &&
        (old.before as Row)?.signature === signature
      )
        return { ok: true, id: old.id, duplicate: true }
      fail('transactionId', 'settled')
    }
    const bankTx = (await ours(tx, 'account.BankTransaction', { id: args.transactionId }))[0]
    if (bankTx?.providerState !== 'posted' || bankTx.direction !== 'inbound' || bankTx.moveId)
      fail('transactionId', 'bankTransaction')
    const bank = await bankOf(tx, bankTx!.bankAccountId),
      { scale } = await ledgerOf(tx)
    const allocations = args.allocations as Row[]
    if (!Array.isArray(allocations) || !allocations.length || allocations.length > 100)
      fail('allocations', 'allocation')
    const seen = new Set(),
      moves: string[] = []
    let total = 0n
    for (const allocation of allocations) {
      if (seen.has(allocation.collectionId)) fail('allocations', 'allocation')
      seen.add(allocation.collectionId)
      const row = await collectionOf(tx, allocation.collectionId),
        fund = await fundOf(tx, row.fundId)
      if (row.state !== 'pending' || row.bankAccountId !== bank.id) fail('allocations', 'allocation')
      const amount = collectionAmount(allocation.amount, scale),
        confirmed = moneyMinor(row.confirmedAmount, scale) + amount
      let adjustedAmount = row.amount
      if (confirmed > moneyMinor(row.amount, scale)) {
        const order = (await ours(tx, 'sale.Order', { id: row.orderId }))[0]!
        if (!text(args.reason)) fail('reason', 'reason')
        if (
          confirmed - moneyMinor(row.amount, scale) >
          moneyMinor((await collectionTotals(tx, order)).remaining, scale)
        )
          fail('allocations', 'exceeds')
        adjustedAmount = minorText(confirmed, scale)
      }
      const codReduction = await resizeCollectionCod(tx, row, moneyMinor(adjustedAmount, scale))
      total += amount
      const paid = await receipt(
        tx,
        { ...row, date: bankTx!.bookingDate, journalId: bank.journalId },
        fund,
        amount,
        bank.liquidityAccountId,
        null,
        `:${String(args.id)}`,
      )
      moves.push(paid.moveId)
      await tx.db.insert('sale.CollectionBankMatch', {
        id: `${String(args.id)}:${String(row.id)}`,
        transactionId: bankTx!.id,
        collectionId: row.id,
        amount: minorText(amount, scale),
        moveId: paid.moveId,
        actorId: tx.actor ?? null,
        createdAt: now(),
        signature,
      })
      await tx.db.update(
        'sale.Collection',
        { id: row.id },
        {
          amount: adjustedAmount,
          codReduction,
          declaredAmount: row.declaredAmount ?? row.amount,
          reason: text(args.reason) || row.reason,
          confirmedAmount: minorText(confirmed, scale),
          state: confirmed === moneyMinor(adjustedAmount, scale) ? 'received' : 'pending',
          revision: Number(row.revision) + 1,
        },
      )
    }
    if (total !== moneyMinor(bankTx!.amount, scale)) fail('allocations', 'bankTotal')
    await saveCollectionBankReconciliation(tx, {
      id: args.id,
      transactionId: bankTx!.id,
      state: 'posted',
      accountingDate: bankTx!.bookingDate,
      allocations,
      writeOffAmount: '0',
      moveId: moves[0],
      actorId: tx.actor ?? null,
      reason: null,
      before: { signature },
      after: { moveIds: moves },
      createdAt: now(),
    })
    await tx.db.update(
      'account.BankTransaction',
      { id: bankTx!.id },
      {
        reconcileState: 'reconciled',
        moveId: moves[0],
        revision: Number(bankTx!.revision) + 1,
        updatedAt: now(),
      },
    )
    return { ok: true, id: args.id, moveIds: moves }
  })
}

export async function submitCollectionHandinHandler(ctx: Ctx, args: Row) {
  return collectionCommand(ctx, async (tx) => {
    const fund = await fundOf(tx, args.fundId)
    const duplicate = await retry(tx, 'sale.CollectionHandin', args)
    if (duplicate) return { ok: true, id: duplicate.id, duplicate: true }
    const { scale } = await ledgerOf(tx),
      allocations = args.allocations as Row[]
    if (!Array.isArray(allocations) || !allocations.length || allocations.length > 100)
      fail('allocations', 'allocation')
    const seen = new Set(),
      reserved = await ours(tx, 'sale.CollectionHandin', {
        fundId: fund.id,
        custodianId: args.custodianId,
        state: 'submitted',
      })
    let expected = 0n
    for (const allocation of allocations) {
      if (seen.has(allocation.collectionId)) fail('allocations', 'allocation')
      seen.add(allocation.collectionId)
      const row = await collectionOf(tx, allocation.collectionId)
      if (
        row.state !== 'held' ||
        row.fundId !== fund.id ||
        row.custodianId !== args.custodianId ||
        reserved.some((handin) => (handin.allocations as Row[]).some((item) => item.collectionId === row.id))
      )
        fail('allocations', 'allocation')
      const amount = collectionAmount(allocation.amount, scale)
      if (amount > moneyMinor(row.amount, scale) - moneyMinor(row.handedAmount, scale))
        fail('allocations', 'exceeds')
      expected += amount
    }
    const amount = collectionAmount(args.amount, scale)
    if (amount !== expected && !text(args.reason)) fail('reason', 'reason')
    if (args.bankAccountId) await bankOf(tx, args.bankAccountId)
    await tx.db.insert('sale.CollectionHandin', {
      id: args.id,
      fundId: fund.id,
      custodianId: args.custodianId,
      bankAccountId: args.bankAccountId ?? null,
      state: 'submitted',
      amount: minorText(amount, scale),
      expectedAmount: minorText(expected, scale),
      allocations,
      date: await collectionDay(tx, args.date),
      reason: text(args.reason) || null,
      actorId: tx.actor ?? null,
      revision: 0,
      signature: collectionSignature(args),
    })
    return { ok: true, id: args.id }
  })
}

export async function decideCollectionHandinHandler(ctx: Ctx, args: Row) {
  return collectionCommand(ctx, async (tx) => {
    const row = (await ours(tx, 'sale.CollectionHandin', { id: args.id }))[0]
    if (!row) fail('id', 'missing')
    const fund = await fundOf(tx, row!.fundId),
      { scale } = await ledgerOf(tx)
    if (
      (args.action === 'approve' && row!.state === 'received') ||
      (args.action === 'reject' && row!.state === 'rejected')
    )
      return { ok: true, id: row!.id, duplicate: true }
    collectionRevision(row!, args)
    if (!['approve', 'reject', 'reverse'].includes(String(args.action))) fail('action', 'method')
    if (args.action !== 'approve' && !text(args.reason)) fail('reason', 'reason')
    if (args.action === 'reverse') {
      if (row!.state !== 'received') fail('id', 'settled')
      const reversalId = await reverseCollectionEntry(
        tx,
        row!.moveId,
        `${String(row!.id)}:reverse`,
        await companyCivilDate(tx),
        text(args.reason),
      )
      if (row!.bankAccountId) await releaseCollectionBankReconciliation(tx, row!.moveId, text(args.reason))
      for (const item of row!.allocations as Row[]) {
        const collection = await collectionOf(tx, item.collectionId)
        await tx.db.update(
          'sale.Collection',
          { id: collection.id },
          {
            handedAmount: minorText(
              moneyMinor(collection.handedAmount, scale) - moneyMinor(item.receivedAmount, scale),
              scale,
            ),
            state: 'held',
            revision: Number(collection.revision) + 1,
          },
        )
      }
      await tx.db.update(
        'sale.CollectionHandin',
        { id: row!.id },
        { state: 'reversed', reversalId, reason: text(args.reason), revision: Number(row!.revision) + 1 },
      )
    } else {
      if (row!.state !== 'submitted') fail('id', 'settled')
      if (args.action === 'reject') {
        await tx.db.update(
          'sale.CollectionHandin',
          { id: row!.id },
          { state: 'rejected', reason: text(args.reason), revision: Number(row!.revision) + 1 },
        )
        return { ok: true, id: row!.id }
      }
      const journal = (await ours(tx, 'account.Journal', { id: fund.journalId }))[0]!
      const bank = row!.bankAccountId ? await bankOf(tx, row!.bankAccountId) : null
      const moveId = `${String(row!.id)}:received`,
        amount = moneyMinor(row!.amount, scale)
      const bankTx = bank ? (await ours(tx, 'account.BankTransaction', { id: args.transactionId }))[0] : null
      if (
        bank &&
        (!bankTx ||
          bankTx.bankAccountId !== bank.id ||
          bankTx.providerState !== 'posted' ||
          bankTx.direction !== 'inbound' ||
          bankTx.moveId ||
          moneyMinor(bankTx.amount, scale) !== amount ||
          (await ours(tx, 'account.BankReconciliation', { transactionId: bankTx.id })).some(
            (match) => match.state !== 'reversed',
          ))
      )
        fail('transactionId', 'bankTransaction')
      await postCollectionEntry(
        tx,
        {
          id: moveId,
          journalId: bank?.journalId ?? fund.journalId,
          date: String(row!.date),
          ref: String(row!.id),
        },
        [
          {
            amount,
            debit: bank?.liquidityAccountId ?? journal.defaultAccountId,
            credit: fund.employeeAccountId,
            creditPartner: row!.custodianId,
          },
        ],
      )
      if (bankTx) {
        await saveCollectionBankReconciliation(tx, {
          id: `${String(row!.id)}:bank-match`,
          transactionId: bankTx.id,
          state: 'posted',
          accountingDate: row!.date,
          allocations: [{ handinId: row!.id, amount: row!.amount }],
          writeOffAmount: '0',
          moveId,
          actorId: tx.actor ?? null,
          before: {},
          after: {},
          createdAt: now(),
        })
        await tx.db.update(
          'account.BankTransaction',
          { id: bankTx.id },
          { reconcileState: 'reconciled', moveId, revision: Number(bankTx.revision) + 1, updatedAt: now() },
        )
      }
      let left = amount
      const allocations: Row[] = []
      for (const item of row!.allocations as Row[]) {
        const collection = await collectionOf(tx, item.collectionId),
          requested = moneyMinor(item.amount, scale)
        const received = left < requested ? left : requested
        const handed = moneyMinor(collection.handedAmount, scale) + received
        if (handed > moneyMinor(collection.amount, scale)) fail('allocations', 'exceeds')
        left -= received
        allocations.push({ ...item, receivedAmount: minorText(received, scale) })
        await tx.db.update(
          'sale.Collection',
          { id: collection.id },
          {
            handedAmount: minorText(handed, scale),
            state: handed === moneyMinor(collection.amount, scale) ? 'handed' : 'held',
            revision: Number(collection.revision) + 1,
          },
        )
      }
      await tx.db.update(
        'sale.CollectionHandin',
        { id: row!.id },
        { state: 'received', allocations, moveId, revision: Number(row!.revision) + 1 },
      )
    }
    return { ok: true, id: row!.id }
  })
}

export async function closeCollectionDeclarationHandler(ctx: Ctx, args: Row) {
  return collectionCommand(ctx, async (tx) => {
    const row = await collectionOf(tx, args.id)
    collectionRevision(row, args)
    if (row.state !== 'pending' || moneyMinor(row.confirmedAmount, (await ledgerOf(tx)).scale) <= 0n)
      fail('id', 'settled')
    if (!text(args.reason)) fail('reason', 'reason')
    await tx.db.update(
      'sale.Collection',
      { id: row.id },
      {
        state: 'received',
        codReduction: await resizeCollectionCod(
          tx,
          row,
          moneyMinor(row.confirmedAmount, (await ledgerOf(tx)).scale),
        ),
        amount: row.confirmedAmount,
        declaredAmount: row.declaredAmount ?? row.amount,
        reason: text(args.reason),
        revision: Number(row.revision) + 1,
      },
    )
    return { ok: true, id: row.id }
  })
}
export async function rejectCollectionHandler(ctx: Ctx, args: Row) {
  return withdrawCollectionHandler(ctx, { ...args, reject: true })
}

export async function reverseCollectionBankMatchHandler(ctx: Ctx, args: Row) {
  return collectionCommand(ctx, async (tx) => {
    if (!text(args.reason)) fail('reason', 'reason')
    const reconciliation = (
      await ours(tx, 'account.BankReconciliation', { transactionId: args.transactionId })
    )[0]
    if (reconciliation?.state !== 'posted') fail('transactionId', 'bankTransaction')
    const matches = (
      await ours(tx, 'sale.CollectionBankMatch', { transactionId: args.transactionId })
    ).filter((row) => row.state !== 'reversed')
    if (!matches.length) fail('transactionId', 'missing')
    const { scale } = await ledgerOf(tx),
      date = await collectionDay(tx, args.date)
    for (const match of matches) {
      const row = await collectionOf(tx, match.collectionId),
        confirmed = moneyMinor(row.confirmedAmount, scale) - moneyMinor(match.amount, scale)
      await reverseCollectionEntry(
        tx,
        match.moveId,
        `collection-bank-reverse:${String(match.id)}`,
        date,
        text(args.reason),
      )
      for (const payment of await ours(tx, 'account.Payment', { moveId: match.moveId }))
        await tx.db.update('account.Payment', { id: payment.id }, { state: 'reversed' })
      const declared = moneyMinor(row.declaredAmount ?? row.amount, scale),
        amount = confirmed > declared ? confirmed : declared
      await tx.db.update(
        'sale.Collection',
        { id: row.id },
        {
          state: 'pending',
          codReduction: await resizeCollectionCod(tx, row, amount),
          amount: minorText(amount, scale),
          confirmedAmount: minorText(confirmed, scale),
          reason: text(args.reason),
          revision: Number(row.revision) + 1,
        },
      )
      await tx.db.update('sale.CollectionBankMatch', { id: match.id }, { state: 'reversed' })
    }
    await releaseCollectionBankReconciliation(tx, reconciliation!.moveId, text(args.reason))
    return { ok: true, id: reconciliation!.id }
  })
}
