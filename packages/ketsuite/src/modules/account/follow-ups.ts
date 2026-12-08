import { defineFn } from '@ketvietlab/ketjs'
import type { Ctx, FnSpec, Row } from '@ketvietlab/ketjs'
import { civilDateAt, moveAccountingDate } from './date.ts'
import { ledgerOf } from './ledger.ts'
import { minorText, moneyMinor } from './money.ts'

export const FOLLOW_UP_STATES = ['open', 'promised', 'disputed', 'paid'] as const
export const FOLLOW_UP_CHANNELS = ['phone', 'email', 'internal'] as const
const effects = [
  'read:account.FollowUpCase',
  'read:partner.Partner',
  'read:account.Move',
  'read:account.MoveLine',
  'read:account.Account',
  'read:company.Company',
]

/** Current overdue customer invoices, in ledger currency, scoped to the active company. */
export async function customerFollowUps(ctx: Ctx, partnerId?: unknown) {
  const { currency, scale, timezone } = await ledgerOf(ctx)
  const companyId = ctx.scope.company!
  const today = civilDateAt(new Date().toISOString(), timezone)
  const partners = new Map((await ctx.db.select('partner.Partner')).map((p) => [String(p.id), p]))
  const cases = await ctx.db.select('account.FollowUpCase', { companyId })
  const accounts = new Set(
    (await ctx.db.select('account.Account', { companyId }))
      .filter((a) => a.accountType === 'asset_receivable')
      .map((a) => a.id),
  )
  const moves = new Map(
    (await ctx.db.select('account.Move', { companyId, state: 'posted', moveType: 'out_invoice' }))
      .filter((m) => moveAccountingDate(m, timezone) <= today)
      .map((m) => [m.id, m]),
  )
  const groups = new Map<
    string,
    {
      id: string
      partnerName: string
      case: Row | null
      invoices: Row[]
      total: string
      currency: string
      today: string
    }
  >()
  const group = (id: string) => {
    if (!groups.has(id))
      groups.set(id, {
        id,
        partnerName: String(partners.get(id)?.name ?? id),
        case: cases.find((c) => c.partnerId === id) ?? null,
        invoices: [],
        total: minorText(0n, scale),
        currency,
        today,
      })
    return groups.get(id)!
  }
  for (const held of cases) if (!partnerId || held.partnerId === partnerId) group(String(held.partnerId))
  for (const line of await ctx.db.select('account.MoveLine', { companyId })) {
    const move = moves.get(line.moveId)
    if (
      !move ||
      !accounts.has(line.accountId) ||
      !move.partnerId ||
      (partnerId && move.partnerId !== partnerId)
    )
      continue
    const due = String(line.dateMaturity ?? move.invoiceDateDue ?? '').slice(0, 10)
    const left = moneyMinor(line.amountResidual, scale)
    if (
      !due ||
      due >= today ||
      left <= 0n ||
      moneyMinor(line.balance, scale) <= 0n ||
      line.reconciled === true
    )
      continue
    const row = group(String(move.partnerId))
    let invoice = row.invoices.find((i) => i.id === move.id)
    if (!invoice) {
      invoice = {
        id: move.id,
        name: move.name,
        dueDate: due,
        amount: minorText(0n, scale),
        currency: move.currency,
      }
      row.invoices.push(invoice)
    }
    invoice.dueDate = String(invoice.dueDate) < due ? invoice.dueDate : due
    invoice.amount = minorText(moneyMinor(invoice.amount, scale) + left, scale)
    row.total = minorText(moneyMinor(row.total, scale) + left, scale)
  }
  for (const row of groups.values())
    row.invoices.sort(
      (a, b) =>
        String(a.dueDate).localeCompare(String(b.dueDate)) || String(a.id).localeCompare(String(b.id)),
    )
  return [...groups.values()].sort(
    (a, b) => a.partnerName.localeCompare(b.partnerName) || a.id.localeCompare(b.id),
  )
}

export const followUpFunctions: Record<string, FnSpec> = {
  customerFollowUps: defineFn({
    input: { partnerId: 'id?' },
    effects,
    agent: true,
    handler: (ctx, args) => customerFollowUps(ctx, args.partnerId),
  }),
  saveCustomerFollowUp: defineFn({
    input: {
      partnerId: 'id',
      state: 'text',
      channel: 'text',
      notes: 'text?',
      promiseDate: 'date?',
      promiseAmount: 'decimal?',
      disputeReason: 'text?',
      nextActionDate: 'date?',
    },
    effects: [...effects, 'write:account.FollowUpCase'],
    idempotent: true,
    handler: async (ctx, args) => {
      const fail = (field: string, code: string) => ({
        ok: false,
        errors: [{ field, code: `account.error.followUp.${code}` }],
      })
      if (!FOLLOW_UP_STATES.includes(args.state as (typeof FOLLOW_UP_STATES)[number]))
        return fail('state', 'invalidState')
      if (!FOLLOW_UP_CHANNELS.includes(args.channel as (typeof FOLLOW_UP_CHANNELS)[number]))
        return fail('channel', 'invalidChannel')
      const row = (await customerFollowUps(ctx, args.partnerId))[0]
      if (!row) return fail('partnerId', 'missing')
      const { scale } = await ledgerOf(ctx)
      if (args.state === 'promised') {
        if (!args.promiseDate) return fail('promiseDate', 'promiseRequired')
        if (
          !args.promiseAmount ||
          moneyMinor(args.promiseAmount, scale) <= 0n ||
          moneyMinor(args.promiseAmount, scale) > moneyMinor(row.total, scale)
        )
          return fail('promiseAmount', 'promiseAmountInvalid')
      }
      if (args.state === 'disputed' && !String(args.disputeReason ?? '').trim())
        return fail('disputeReason', 'disputeRequired')
      if (args.state === 'paid' && row.invoices.length) return fail('state', 'notPaid')
      const companyId = ctx.scope.company!
      const id =
        row.case?.id ??
        `follow-up:${encodeURIComponent(companyId)}:${encodeURIComponent(String(args.partnerId))}`
      const values = {
        partnerId: args.partnerId,
        state: args.state,
        promiseDate: args.state === 'promised' ? args.promiseDate : null,
        promiseAmount:
          args.state === 'promised' ? minorText(moneyMinor(args.promiseAmount, scale), scale) : null,
        disputeReason: args.state === 'disputed' ? String(args.disputeReason).trim() : null,
        nextActionAt: args.nextActionDate ? `${args.nextActionDate}T00:00:00.000Z` : null,
        snapshot: {
          channel: args.channel,
          notes: String(args.notes ?? ''),
          invoices: row.invoices,
          total: row.total,
          currency: row.currency,
          asOf: row.today,
        },
        updatedAt: new Date().toISOString(),
      }
      await ctx.db.insertIfAbsent('account.FollowUpCase', { id, ownerId: null, ...values })
      // The unique customer key also recovers a case created concurrently with a different id.
      const held = (await ctx.db.select('account.FollowUpCase', { companyId, partnerId: args.partnerId }))[0]!
      await ctx.db.update('account.FollowUpCase', { id: held.id, companyId }, values)
      return { ok: true, id: held.id }
    },
  }),
}
