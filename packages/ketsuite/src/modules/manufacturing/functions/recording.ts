import { defineFn } from '@ketvietlab/ketjs'
import type { Ctx, FnSpec, Row } from '@ketvietlab/ketjs'
import { AUTHORIZATION_READ_EFFECTS, effectiveFunctionKeys } from '../../user/authorization.ts'
import { clean, company, issue, now, operatorCandidates, ours, type InputRow } from './shared.ts'

/**
 * Who records use on an order (M11, owner 10-11-2026). The floor records on every order, as before.
 * Sales records for the floor on the orders its sales opened: a salesperson on the orders of the
 * sales they made, a sales lead on every order opened by a sale someone is named the salesperson of
 * (Q20). Sales names who on the floor reported the figures; the floor reports for itself unless it
 * names someone else.
 *
 * What a reader holds decides, on the server: `recordsForFloor` comes with running orders,
 * `recordsForAnySale` with leading sales, and recording itself with either running orders or
 * recording for sales. The two markers do nothing when called; they exist to be granted, so a role
 * screen shows them beside everything else the role may do.
 */

export const FLOOR_MARKER = 'manufacturing.recordsForFloor'
export const ANY_SALE_MARKER = 'manufacturing.recordsForAnySale'

/**
 * The pieces a deployment counted for a posted line, under a key no posted value can carry: input
 * arrives as JSON, which has no symbols, so only code that wraps `consumeProduction` sets it, after
 * checking the count. A `countedPieces` anyone posts is ignored. Only a whole count is logged.
 */
export const COUNTED_PIECES = Symbol.for('ketsuite.manufacturing.countedPieces')

/** The whole count of pieces a wrapper put on a posted line, if any. */
export const countedPiecesOf = (input: unknown): string | null => {
  const value = input && typeof input === 'object' ? (input as Record<symbol, unknown>)[COUNTED_PIECES] : null
  const count = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : Number.NaN
  return Number.isSafeInteger(count) ? String(count) : null
}

export const RECORDING_EFFECTS = [
  'read:manufacturing.Production',
  'read:sale.Order',
  'read:user.User',
  'read:user.Membership',
  ...AUTHORIZATION_READ_EFFECTS,
]

export const REPORT_EFFECTS = [
  'read:manufacturing.ConsumptionReport',
  'write:manufacturing.ConsumptionReport',
]

export type Recording =
  | { may: true; forSale: boolean }
  | {
      may: false
      code:
        | 'manufacturing.error.recordNoSale'
        | 'manufacturing.error.recordNoSeller'
        | 'manufacturing.error.recordNotYourSale'
    }

/** Whether the actor may record use on the order, and whether they record for sales. */
export async function recordingOf(ctx: Ctx, row: Row): Promise<Recording> {
  // A job, a fixture or a deployment that does not hold permissions to account records as the floor.
  if (!ctx.actor || !ctx.manifest.permissions.coverageRequired) return { may: true, forSale: false }
  const keys = await effectiveFunctionKeys(ctx, ctx.actor)
  if (keys === null || keys.includes(FLOOR_MARKER)) return { may: true, forSale: false }
  if (!row.saleOrderId) return { may: false, code: 'manufacturing.error.recordNoSale' }
  // Who sold it is the sale's salesperson (Q20); a sale nobody is named on has no one to record for it.
  const sale = (await ours(ctx, 'sale.Order', { id: String(row.saleOrderId) }))[0]
  const seller = sale?.userId == null || sale.userId === '' ? null : String(sale.userId)
  if (!seller) return { may: false, code: 'manufacturing.error.recordNoSeller' }
  if (keys.includes(ANY_SALE_MARKER)) return { may: true, forSale: true }
  return seller === ctx.actor
    ? { may: true, forSale: true }
    : { may: false, code: 'manufacturing.error.recordNotYourSale' }
}

/**
 * Who reported the figures, or a refusal. Sales must name someone on the floor; the floor may, and
 * otherwise reported them itself.
 */
export async function reporterOf(
  ctx: Ctx,
  forSale: boolean,
  posted: unknown,
): Promise<{ ok: true; reportedBy: string | null } | { ok: false; errors: Row[] }> {
  const named = clean(posted)
  if (!named) {
    if (forSale) return { ok: false, errors: [issue('reportedBy', 'manufacturing.error.reporterRequired')] }
    return { ok: true, reportedBy: ctx.actor ?? null }
  }
  if (!forSale && named === ctx.actor) return { ok: true, reportedBy: named }
  const floor = await operatorCandidates(ctx)
  return floor.some((person) => person.id === named)
    ? { ok: true, reportedBy: named }
    : { ok: false, errors: [issue('reportedBy', 'manufacturing.error.reporterRequired')] }
}

/** The lines a save dropped from an order and added to it. */
export type LineChanges = {
  removed: Array<{ productId: string; uomId: string }>
  added: Array<{ productId: string; uomId: string }>
}

/**
 * One record of use: the transfer it issued and the lines it raised, with the lines the same save
 * dropped or added. A save that only changed the lines has no transfer and raises nothing (#2249).
 */
export async function writeReport(
  ctx: Ctx,
  row: Row,
  pickingId: string | null,
  forSale: boolean,
  reportedBy: string | null,
  lines: Array<{
    productId: string
    uomId: string
    quantity: string
    consumed: string
    pieces: string | null
  }>,
  changes: LineChanges | null,
) {
  const changed = changes && (changes.removed.length || changes.added.length) ? changes : null
  if (!pickingId && !changed) return
  const report = (key: string) =>
    ctx.db.insertIfAbsent('manufacturing.ConsumptionReport', {
      id: `${company(ctx)}:report:${key}`,
      productionId: row.id,
      pickingId,
      recordedBy: ctx.actor ?? null,
      reportedBy,
      forSale,
      lines,
      changes: changed,
      recordedAt: now(),
    })
  // One row per transfer: a record retried for the same transfer keeps the row it has.
  if (pickingId) {
    await report(pickingId)
    return
  }
  // A save with no transfer is numbered after the other saves of the order that had none. Another
  // save in flight may take that number first, so this one takes the next free one rather than
  // being dropped (T-16).
  let next =
    (await ours(ctx, 'manufacturing.ConsumptionReport', { productionId: row.id })).filter(
      (entry) => entry.pickingId == null,
    ).length + 1
  for (let tries = 0; tries < 100; tries++, next++) {
    const written = await report(`${String(row.id)}:lines:${next}`)
    if ('dryRun' in written || written.inserted) return
  }
  throw new Error(`manufacturing: no free number for a record of order ${String(row.id)}`)
}

const marker = (held: string): FnSpec =>
  defineFn({
    input: {},
    output: { ok: 'bool', held: 'text' },
    effects: [],
    handler: () => ({ ok: true, held }),
  })

const nameOf = (people: Map<string, string>, id: unknown) =>
  id == null ? null : { id: String(id), name: people.get(String(id)) ?? String(id) }

/** Records of use, latest first: by when they were recorded, then by id for those recorded at once. */
export const latestFirst = (a: Row, b: Row) =>
  String(b.recordedAt).localeCompare(String(a.recordedAt)) || String(b.id).localeCompare(String(a.id))

/** Who recorded and who reported each record, by name, as `{ id, name }` per person. */
export async function reportPeople(ctx: Ctx, reports: Row[]) {
  const ids = [...new Set(reports.flatMap((report) => [report.recordedBy, report.reportedBy]))].filter(
    (id) => id != null,
  )
  const people = new Map<string, string>()
  for (const id of ids) {
    const user = (await ctx.db.select('user.User', { id }))[0]
    if (user) people.set(String(id), clean(user.name) || String(user.login ?? id))
  }
  return (id: unknown) => nameOf(people, id)
}

export const recordingFunctions: Record<string, FnSpec> = {
  recordsForFloor: marker('floor'),
  recordsForAnySale: marker('anySale'),
  /**
   * What the reader may do with an order's use: record it, for sales or as the floor, and the
   * people on the floor who may have reported it. A refusal says why, in the words a record answers.
   */
  recordingOptions: defineFn({
    input: { id: 'id' },
    output: { record: 'bool', forSale: 'bool', code: 'text?', reporters: 'json' },
    effects: RECORDING_EFFECTS,
    handler: async (ctx, args: InputRow) => {
      const row = (await ours(ctx, 'manufacturing.Production', { id: args.id }))[0]
      if (!row || !['confirmed', 'in_progress'].includes(String(row.state)))
        return { record: false, forSale: false, code: null, reporters: [] }
      const recording = await recordingOf(ctx, row)
      if (!recording.may) return { record: false, forSale: false, code: recording.code, reporters: [] }
      return {
        record: true,
        forSale: recording.forSale,
        code: null,
        reporters: (await operatorCandidates(ctx)).filter((person) => person.id !== ctx.actor),
      }
    },
  }),
  /** The records of use on an order, latest first, with who recorded and who reported each. */
  listConsumptionReports: defineFn({
    input: { productionId: 'id' },
    output: {
      id: 'id',
      pickingId: 'text?',
      recordedBy: 'json?',
      reportedBy: 'json?',
      forSale: 'bool',
      lines: 'json',
      changes: 'json?',
      recordedAt: 'datetime',
    },
    effects: ['read:manufacturing.ConsumptionReport', 'read:user.User'],
    handler: async (ctx, args: InputRow) => {
      const reports = await ours(ctx, 'manufacturing.ConsumptionReport', { productionId: args.productionId })
      const person = await reportPeople(ctx, reports)
      return reports.sort(latestFirst).map((report) => ({
        id: String(report.id),
        pickingId: report.pickingId == null ? null : String(report.pickingId),
        recordedBy: person(report.recordedBy),
        reportedBy: person(report.reportedBy),
        forSale: report.forSale === true,
        lines: Array.isArray(report.lines) ? report.lines : [],
        changes: report.changes && typeof report.changes === 'object' ? report.changes : null,
        recordedAt: String(report.recordedAt),
      }))
    },
  }),
}
