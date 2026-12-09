import { randomUUID } from 'node:crypto'
import { KetError } from '@ketvietlab/ketjs'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { ours } from '../shared/scope.ts'
import { invalid } from '../functions/shared.ts'

/**
 * Payment methods. The four methods are fixed; accounting binds each to one cash or bank journal
 * (whose default account is the money's side of the entry), and the company's default receivable
 * account (account.Defaults) is the other side. A seller only names the method: the journal and
 * the accounts never come from the request. Later invoice and tax work reads the same table.
 */
export const PAYMENT_METHODS = ['cash', 'transfer', 'cod', 'card'] as const
export type PaymentMethodKey = (typeof PAYMENT_METHODS)[number]
export const isPaymentMethod = (value: unknown): value is PaymentMethodKey =>
  PAYMENT_METHODS.includes(value as PaymentMethodKey)

const refused = (field: string, reason: string) => invalid(field, `sale.error.paymentMethod.${reason}`)

/** The journal and accounts a method posts to, or what is missing. */
export async function resolvePaymentMethod(
  ctx: Ctx,
  method: unknown,
): Promise<
  | { ok: true; journalId: string; receivableAccountId: string }
  | { ok: false; reason: 'unknown' | 'unconfigured' }
> {
  if (!isPaymentMethod(method)) return { ok: false, reason: 'unknown' }
  const row = (await ours(ctx, 'sale.PaymentMethod', { method }))[0]
  const journal = row ? (await ours(ctx, 'account.Journal', { id: row.journalId }))[0] : undefined
  const defaults = (await ours(ctx, 'account.Defaults'))[0]
  const receivable = defaults?.receivableAccountId
    ? (await ours(ctx, 'account.Account', { id: defaults.receivableAccountId }))[0]
    : undefined
  if (
    !row ||
    !journal ||
    journal.active === false ||
    !journal.defaultAccountId ||
    !['bank', 'cash'].includes(String(journal.type)) ||
    !receivable ||
    receivable.accountType !== 'asset_receivable'
  )
    return { ok: false, reason: 'unconfigured' }
  return { ok: true, journalId: String(journal.id), receivableAccountId: String(receivable.id) }
}

/** The four methods with whether each is ready; the journal and account only for `detail`. */
export async function listPaymentMethods(ctx: Ctx, args: Row) {
  const detail = args.detail === true
  const [journals, accounts] = await Promise.all([ours(ctx, 'account.Journal'), ours(ctx, 'account.Account')])
  const out: Row[] = []
  for (const method of PAYMENT_METHODS) {
    const row = (await ours(ctx, 'sale.PaymentMethod', { method }))[0]
    const journal = row ? journals.find((j) => j.id === row.journalId) : undefined
    const account = journal?.defaultAccountId
      ? accounts.find((a) => a.id === journal.defaultAccountId)
      : undefined
    const resolved = await resolvePaymentMethod(ctx, method)
    out.push({
      id: method,
      method,
      configured: resolved.ok,
      ...(detail
        ? {
            journalId: journal ? String(journal.id) : null,
            journalName: journal ? `${String(journal.name)} (${String(journal.code)})` : null,
            accountId: account ? String(account.id) : null,
            accountName: account ? `${String(account.code)} · ${String(account.name)}` : null,
            revisionId: row ? String(row.revisionId) : '',
          }
        : {}),
    })
  }
  return out
}

/** Bind a method to a cash or bank journal. Only accounting's bundle reaches this function. */
export async function savePaymentMethod(ctx: Ctx, args: Row) {
  if (!isPaymentMethod(args.method)) return refused('method', 'unknown')
  return ctx.tx(async (tx) => {
    const journal = (await ours(tx, 'account.Journal', { id: args.journalId }))[0]
    if (!journal || journal.active === false) return refused('journalId', 'journalMissing')
    if (!['bank', 'cash'].includes(String(journal.type)) || !journal.defaultAccountId)
      return refused('journalId', 'journalNotLiquidity')
    const current = (await ours(tx, 'sale.PaymentMethod', { method: args.method }))[0]
    if (current && args.expectedRevisionId !== current.revisionId)
      return refused('expectedRevisionId', 'conflict')
    const revisionId = randomUUID()
    if (current) {
      const held = await tx.db.compareAndSet(
        'sale.PaymentMethod',
        { id: current.id },
        { revisionId: current.revisionId },
        { journalId: args.journalId, revisionId },
      )
      if (!('dryRun' in held) && !held.matched)
        throw new KetError({ code: 'conflict', message: 'The payment method changed; reload before saving.' })
    } else
      await tx.db.insert('sale.PaymentMethod', {
        id: randomUUID(),
        method: args.method,
        journalId: args.journalId,
        revisionId,
      })
    return { ok: true, id: args.method, revisionId }
  })
}
