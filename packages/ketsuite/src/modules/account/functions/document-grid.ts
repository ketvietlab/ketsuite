import { defineFn, type Ctx, type Row } from '@ketvietlab/ketjs'
import { buildInvoiceDraft, createInvoiceFunction } from './invoices.ts'
import { DraftMoveBoundaryError, replaceDraftMove } from '../draft-moves.ts'
import { invalid, refused } from '../validation.ts'
import { ledgerOf, accountOf } from '../ledger.ts'
import { moneyMinor, minorText } from '../money.ts'

/** Only manually composed documents belong to this editor. Source modules own their lines. */
export function manualDocument(move: Row, lines: Row[]): boolean {
  if (move.sourceModule || move.reversalOfId || move.closingEntry) return false
  if (lines.some((line) => line.saleLineId || line.purchaseLineId)) return false
  return (
    move.moveType === 'entry' ||
    (['out_invoice', 'in_invoice'].includes(String(move.moveType)) &&
      lines.every(
        (line) =>
          String(line.id).startsWith(`${move.id}:base`) ||
          String(line.id).startsWith(`${move.id}:tax`) ||
          line.id === `${move.id}:counterpart`,
      ))
  )
}

export async function applyDocumentGridHandler(ctx: Ctx, args: Row) {
  try {
    return await ctx.tx(async (tx) => {
      const move = (await tx.db.select('account.Move', { id: args.id }))[0]
      if (!move) return invalid('id', 'moveMissing')
      if (move.state !== 'draft') return invalid('id', 'lineDraftOnly')
      if (
        !Number.isSafeInteger(args.expectedRevision) ||
        Number(move.revision ?? 0) !== args.expectedRevision
      )
        return invalid('expectedRevision', 'moveConcurrent')
      const saved = await tx.db.select('account.MoveLine', { moveId: move.id })
      if (!manualDocument(move, saved)) return invalid('id', 'moveSourceOwned')
      // Only an explicit per-line snapshot proves membership, including [] and
      // zero/rounded-zero taxes. Posting shares omit zero amounts and are not evidence.
      const bases = saved.filter((line) => String(line.id).startsWith(`${move.id}:base`))
      if (move.moveType !== 'entry' && bases.some((line) => !Array.isArray(line.taxIds)))
        return invalid('lines', 'documentTaxSelectionMissing')
      if (!Array.isArray(args.lines) || !args.lines.length || args.lines.length > 500)
        return invalid('lines', 'invoiceLinesEmpty')
      const input: Row[] = []
      for (const [at, value] of args.lines.entries()) {
        if (!value || typeof value !== 'object' || Array.isArray(value))
          return invalid(`lines.${at}`, 'invoiceLineRequired')
        const row = value as Row
        for (const [field, model] of [
          ['productId', 'product.Product'],
          ['productUomId', 'uom.Unit'],
          ['partnerId', 'partner.Partner'],
        ] as const) {
          if (row[field] && !(await tx.db.select(model, { id: row[field] }))[0])
            return invalid(`lines.${at}.${field}`, 'invoiceLineRequired')
        }
        input.push(row)
      }
      let built: { move: Row; lines: Row[] }
      if (move.moveType !== 'entry') {
        const counterpart = saved.find((line) => line.id === `${move.id}:counterpart`)
        if (!counterpart) return invalid('id', 'moveSourceOwned')
        const result = await buildInvoiceDraft(tx, {
          ...move,
          counterpartAccountId: counterpart.accountId,
          lines: input.map((row) => ({
            description: row.description,
            lineKind: row.lineKind,
            productId: row.productId || undefined,
            productUomId: row.productUomId || undefined,
            quantity: row.quantity,
            priceUnit: row.priceUnit,
            discount: row.discount || '0',
            taxId: row.taxId || undefined,
            taxIds: row.taxIds,
            lineAccountId: row.accountId,
          })),
        })
        if ('ok' in result) return result
        built = result
      } else {
        const { scale } = await ledgerOf(tx)
        const lines: Row[] = []
        for (const [at, row] of input.entries()) {
          const account = await accountOf(tx, row.accountId)
          if (!account) return invalid(`lines.${at}.accountId`, 'accountMissing')
          let debit: bigint, credit: bigint
          try {
            debit = moneyMinor(row.debit || '0', scale)
            credit = moneyMinor(row.credit || '0', scale)
          } catch {
            return invalid(`lines.${at}.debit`, 'moneyExactString')
          }
          if (debit < 0n || credit < 0n || (debit > 0n && credit > 0n))
            return invalid(`lines.${at}.debit`, 'lineSideBoth')
          lines.push({
            id: `${move.id}:manual:${at}`,
            moveId: move.id,
            name: String(row.description ?? ''),
            accountId: row.accountId,
            partnerId: row.partnerId || null,
            debit: minorText(debit, scale),
            credit: minorText(credit, scale),
            balance: minorText(debit - credit, scale),
            amountResidual: minorText(account.reconcile ? debit + credit : 0n, scale),
            reconciled: false,
            sequence: at + 10,
          })
        }
        built = { move, lines }
      }
      await replaceDraftMove(tx, built, args.expectedRevision as number)
      return { ok: true, id: move.id, revision: Number(args.expectedRevision) + 1 }
    })
  } catch (error) {
    if (error instanceof DraftMoveBoundaryError) {
      if (error.field === 'expectedRevision') return invalid(error.field, 'moveConcurrent')
      return { ok: false, errors: [{ field: error.field, message: error.message }] }
    }
    return refused('lines', error)
  }
}

export async function documentPartnerBalanceHandler(ctx: Ctx, args: Row) {
  const { scale, timezone, currency } = await ledgerOf(ctx)
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: timezone }).format(new Date())
  const posted = new Set((await ctx.db.select('account.Move', { state: 'posted' })).map((m) => m.id))
  const accounts = new Map((await ctx.db.select('account.Account', {})).map((a) => [a.id, a.accountType]))
  let receivable = 0n,
    payable = 0n,
    overdueReceivable = 0n,
    overduePayable = 0n
  for (const line of await ctx.db.select('account.MoveLine', { partnerId: args.partnerId })) {
    if (!posted.has(line.moveId)) continue
    const type = accounts.get(line.accountId)
    if (type !== 'asset_receivable' && type !== 'liability_payable') continue
    const positive =
      type === 'asset_receivable'
        ? moneyMinor(line.balance, scale) > 0n
        : moneyMinor(line.balance, scale) < 0n
    const amount = moneyMinor(line.amountResidual ?? '0', scale) * (positive ? 1n : -1n)
    const overdue = Boolean(line.dateMaturity && String(line.dateMaturity).slice(0, 10) < day)
    if (type === 'asset_receivable') {
      receivable += amount
      if (overdue) overdueReceivable += amount
    } else {
      payable += amount
      if (overdue) overduePayable += amount
    }
  }
  return {
    currency,
    receivable: minorText(receivable, scale),
    payable: minorText(payable, scale),
    overdueReceivable: minorText(overdueReceivable, scale),
    overduePayable: minorText(overduePayable, scale),
  }
}

export const documentGridFunctions = {
  documentPartnerBalance: defineFn({
    input: { partnerId: 'id' },
    effects: ['read:account.Move', 'read:account.MoveLine', 'read:account.Account', 'read:company.Company'],
    handler: documentPartnerBalanceHandler,
  }),
  applyDocumentGrid: defineFn({
    input: { id: 'id', expectedRevision: 'int', lines: 'json' },
    effects: [
      ...new Set([...(createInvoiceFunction.effects ?? []), 'read:uom.Unit', 'read:partner.Partner']),
    ],
    idempotent: true,
    handler: applyDocumentGridHandler,
  }),
}
