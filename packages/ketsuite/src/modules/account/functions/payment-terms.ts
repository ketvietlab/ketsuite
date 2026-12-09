import { randomUUID } from 'node:crypto'
import { KetError, asc, defineFn, eq, from, translator } from '@ketvietlab/ketjs'
import type { Ctx, FnSpec, Row } from '@ketvietlab/ketjs'
import { recordChange } from '../audit.ts'
import { narrowFolded } from '../querying.ts'
import { canonicalDecimalText, compareDecimals, decimalSign } from '../money.ts'
import { ACCOUNT_SETUP_EFFECTS, ensureCompanyAccounting } from '../setup.ts'
import { PAYMENT_TERM_VALUES, PAYMENT_TERM_DELAY_TYPES } from '../vocabulary.ts'
import { invalid } from '../validation.ts'

export async function listPaymentTermsHandler(ctx: Ctx, args: Row) {
  await ensureCompanyAccounting(ctx)
  const T = ctx.table('account.PaymentTerm')
  const q = from(T).orderBy(asc(T.name)).preload('lines')
  return narrowFolded(await ctx.db.all(args.includeArchived ? q : q.where(eq(T.active, true))), args, [
    'name',
  ])
}

export const listPaymentTermsFunction = defineFn({
  // `search` and `limit` let a relation picker read the list as people type.
  input: { includeArchived: 'bool?', search: 'text?', limit: 'int?' },
  effects: ['read:account.PaymentTerm', 'read:account.PaymentTermLine', ...ACCOUNT_SETUP_EFFECTS],
  agent: true,
  handler: listPaymentTermsHandler,
})

export async function savePaymentTermHandler(ctx: Ctx, args: Row) {
  const existing = (await ctx.db.select('account.PaymentTerm', { id: args.id }))[0]
  const values = { ...args, active: args.active ?? true }
  const cs = ctx
    .change('account.PaymentTerm', values, existing ?? null)
    .cast(['id', 'name', 'note', 'active'])
    .required(['name'])
  if (!cs.valid) return { ok: false, errors: cs.errors }
  await ctx.db.commit(cs, existing ? { id: args.id } : undefined)
  if (existing)
    await recordChange(
      ctx,
      'paymentTerm',
      args.id,
      existing,
      (await ctx.db.select('account.PaymentTerm', { id: args.id }))[0],
    )
  return { ok: true, id: args.id }
}

export const savePaymentTermFunction = defineFn({
  input: { id: 'id', name: 'text', note: 'text?', active: 'bool?' },
  output: { ok: 'bool', id: 'id?', errors: 'json?' },
  effects: ['read:account.PaymentTerm', 'write:account.PaymentTerm', 'write:account.AuditEvent'],
  idempotent: true,
  agent: true,
  handler: savePaymentTermHandler,
})

export async function savePaymentTermLineHandler(ctx: Ctx, args: Row) {
  if (!(await ctx.db.select('account.PaymentTerm', { id: args.paymentId }))[0])
    return invalid('paymentId', 'paymentTermMissing')
  if (!PAYMENT_TERM_VALUES.includes(args.value as never)) return invalid('value', 'termValueUnsupported')
  if (!PAYMENT_TERM_DELAY_TYPES.includes(args.delayType as never))
    return invalid('delayType', 'termDelayUnsupported')
  let valueAmount: string
  try {
    valueAmount = canonicalDecimalText(args.valueAmount)
  } catch {
    return invalid('valueAmount', 'moneyExactString')
  }
  if (args.value === 'percent' && (decimalSign(valueAmount) < 0 || compareDecimals(valueAmount, '100') > 0))
    return invalid('valueAmount', 'termPercentRange')
  const existing = (await ctx.db.select('account.PaymentTermLine', { id: args.id }))[0]
  const values = { ...args, valueAmount, sequence: args.sequence ?? 10 }
  const cs = ctx
    .change('account.PaymentTermLine', values, existing ?? null)
    .cast(['id', 'paymentId', 'value', 'valueAmount', 'delayType', 'nbDays', 'daysNextMonth', 'sequence'])
    .required(['paymentId', 'value', 'valueAmount', 'delayType'])
  if (!cs.valid) return { ok: false, errors: cs.errors }
  await ctx.db.commit(cs, existing ? { id: args.id } : undefined)
  return { ok: true, id: args.id }
}

export const savePaymentTermLineFunction = defineFn({
  input: {
    id: 'id',
    paymentId: 'id',
    value: 'text',
    valueAmount: 'decimal',
    delayType: 'text',
    nbDays: 'int',
    daysNextMonth: 'int?',
    sequence: 'int?',
  },
  output: { ok: 'bool', id: 'id?', errors: 'json?' },
  effects: ['read:account.PaymentTerm', 'read:account.PaymentTermLine', 'write:account.PaymentTermLine'],
  idempotent: true,
  agent: true,
  handler: savePaymentTermLineHandler,
})

/** The longest delay a term made from a picker may give: a year. */
export const PAYMENT_TERM_DAYS_MAX = 365

/** Two names are the same term when they differ only in case or spacing. */
const termNameKey = (value: unknown): string =>
  String(value ?? '')
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('vi')

/**
 * A payment term created from a relation picker (the quotation's and the customer's payment
 * term field): a typed name and a number of days become a term whose one line asks for the
 * whole amount that many days after the document date, written together in one transaction.
 * Terms paid in instalments or at a month's end are set up on the payment terms screen, and so
 * is every change to a term that exists: the picker's own **Edit** command is refused here. A
 * name already used by a term of the company, archived or not, is refused rather than made
 * twice. A refusal is thrown with its message in the caller's language, because the picker
 * shows an error it is answered with and would read a returned `{ ok: false }` as a saved term.
 * Every value arrives as text, the way the picker's dialog posts it.
 */
export async function createPaymentTermHandler(ctx: Ctx, args: Row) {
  const say = translator(ctx.manifest, args.lang === 'en' ? 'en' : 'vi')
  const refuse = (key: string, params: Record<string, unknown> = {}): never => {
    throw new KetError({
      code: 'E_ACCOUNT_PAYMENT_TERM_REFUSED',
      module: 'account',
      message: say(`account.error.${key}`, params),
    })
  }
  const name = String(args.name ?? '')
    .trim()
    .replace(/\s+/g, ' ')
  if (!name) refuse('paymentTermNameRequired')
  const days = String(args.nbDays ?? '').trim()
  if (!/^\d{1,3}$/.test(days) || Number(days) > PAYMENT_TERM_DAYS_MAX)
    refuse('paymentTermDays', { max: PAYMENT_TERM_DAYS_MAX })
  return ctx.tx(async (tx) => {
    if ((await tx.db.select('account.PaymentTerm', { id: args.id })).length) refuse('paymentTermEditOnScreen')
    // Take the company's guard row before reading names, so a second caller creating the
    // same name waits here rather than racing past the check below; its read after the
    // wait is a new statement and sees the term the first caller made.
    const guardId = `payment-terms:${String(tx.scope?.company ?? '')}`
    await tx.db.insertIfAbsent('account.PaymentTermGuard', {
      id: guardId,
      updatedAt: new Date().toISOString(),
    })
    await tx.db.update('account.PaymentTermGuard', { id: guardId }, { updatedAt: new Date().toISOString() })
    const T = tx.table('account.PaymentTerm')
    const taken = (await tx.db.all(from(T))).find((row) => termNameKey(row.name) === termNameKey(name))
    if (taken) refuse(taken.active ? 'paymentTermNameTaken' : 'paymentTermNameArchived', { name: taken.name })
    const saved = (await savePaymentTermHandler(tx, { id: args.id, name, active: true })) as {
      ok: boolean
      errors?: { code?: string }[]
    }
    if (!saved.ok) refuse('paymentTermNameRequired')
    const line = (await savePaymentTermLineHandler(tx, {
      id: randomUUID(),
      paymentId: args.id,
      value: 'percent',
      valueAmount: '100',
      delayType: 'days_after',
      nbDays: Number(days),
      sequence: 10,
    })) as { ok: boolean }
    if (!line.ok) refuse('paymentTermDays', { max: PAYMENT_TERM_DAYS_MAX })
    return { id: args.id, name }
  })
}

export const createPaymentTermFunction = defineFn({
  input: { id: 'id', name: 'text', nbDays: 'text', lang: 'text?' },
  output: { id: 'id', name: 'text' },
  effects: [
    'read:account.PaymentTerm',
    'write:account.PaymentTerm',
    'read:account.PaymentTermLine',
    'write:account.PaymentTermLine',
    'read:account.PaymentTermGuard',
    'write:account.PaymentTermGuard',
  ],
  idempotent: true,
  handler: createPaymentTermHandler,
})

export const paymentTermsFunctions: Record<string, FnSpec> = {
  createPaymentTerm: createPaymentTermFunction,
  listPaymentTerms: listPaymentTermsFunction,
  savePaymentTerm: savePaymentTermFunction,
  savePaymentTermLine: savePaymentTermLineFunction,
}
