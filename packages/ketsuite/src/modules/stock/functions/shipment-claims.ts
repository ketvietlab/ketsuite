import { createHash } from 'node:crypto'
import { defineFn, type Ctx, type FnSpec, type Row } from '@ketvietlab/ketjs'
import { minorText } from '../../account/money.ts'
import { joinAccountingTransaction } from '../../account/transaction-stages.ts'
import { companyCivilDate } from '../../company/civil-date.ts'
import {
  collectionCommand,
  COLLECTION_LEDGER_EFFECTS,
  postCollectionEntry,
} from '../../sale/collection/ledger.ts'
import { ours } from '../scope.ts'
import { moneyMinor, scaleFor, stockJournalSetting } from '../valuation.ts'
import { warehousePeople } from '../warehouse-users.ts'
import { CLAIM_ACCOUNT_FIELDS } from './valuation.ts'

/**
 * #2338 (B6 of #1963): a parcel lost or damaged after the carrier took it. The claim records what happened, its
 * evidence, who answers for it, what the company asks and what the carrier agreed, and links the driver's advance
 * it leaves outstanding. Opening, sending, rejecting and withdrawing post nothing. The carrier accepting posts the
 * compensation once (see `postCompensation`). While a claim is open the parcel cannot be delivered, failed,
 * retried, returned, partly delivered or given another way to collect, so nothing marks it delivered or refunds
 * the advance behind the claim's back; an accepted claim keeps the parcel for good.
 */
export const CLAIM_KINDS = ['lost', 'damaged'] as const
export const CLAIM_LIABILITIES = ['carrier', 'company', 'undetermined'] as const
export const CLAIM_STATES = ['open', 'submitted', 'accepted', 'rejected', 'withdrawn'] as const
/** Where each step may go from: a decided claim cannot be withdrawn. */
const MOVES: Record<string, readonly string[]> = {
  submitted: ['open'],
  accepted: ['submitted'],
  rejected: ['submitted'],
  withdrawn: ['open', 'submitted'],
}
const EDITABLE = ['open', 'submitted']
const CLAIMABLE = ['shipping', 'failed']
const MAX_EVIDENCE = 10
const EVIDENCE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf']
const MAX_AMOUNT = 100_000_000n

class ClaimRefused extends Error {
  result: Row
  constructor(field: string, key: string) {
    super(key)
    this.result = { ok: false, errors: [{ field, messageKey: `stock.error.${key}` }] }
  }
}
const refuse = (field: string, key: string): never => {
  throw new ClaimRefused(field, key)
}
const run = async (body: () => Promise<Row>): Promise<Row> => {
  try {
    return await body()
  } catch (error) {
    if (error instanceof ClaimRefused) return error.result
    throw error
  }
}
const matched = (result: unknown) => 'dryRun' in (result as Row) || (result as Row).matched === true
const textOf = (value: unknown, field: string, max: number, required = true) => {
  const text = String(value ?? '').trim()
  if (required && !text) refuse(field, 'claimRequired')
  return text.slice(0, max)
}
const oneOf = <T extends string>(value: unknown, values: readonly T[], field: string): T => {
  const text = String(value ?? '')
  if (!values.includes(text as T)) refuse(field, 'claimChoice')
  return text as T
}
/** A whole, positive amount in the company's currency, no more than a parcel's COD may be. */
const amountOf = (value: unknown, scale: number, field: string) => {
  const text = String(value ?? '').trim()
  if (!/^\d+(\.\d+)?$/.test(text)) return refuse(field, 'claimAmount')
  const [, fraction = ''] = text.split('.')
  if (fraction.replace(/0+$/, '').length > scale) return refuse(field, 'claimAmount')
  const minor = moneyMinor(text, scale)
  if (minor <= 0n || minor > MAX_AMOUNT * 10n ** BigInt(scale)) return refuse(field, 'claimAmount')
  return minor
}
const signatureOf = (args: Row) =>
  createHash('sha256')
    .update(
      JSON.stringify(
        ['id', 'kind', 'description', 'liability', 'claimAmount', 'handlerId'].map((key) => [
          key,
          String(args[key] ?? ''),
        ]),
      ),
    )
    .digest('hex')
async function handlerOf(ctx: Ctx, value: unknown) {
  const id = String(value ?? '').trim()
  if (!id) return null
  if (!(await warehousePeople(ctx, [id])).length) refuse('handlerId', 'claimHandler')
  return id
}
const step = (ctx: Ctx, action: string, from: string | null, to: string) => ({
  action,
  from,
  to,
  actorId: ctx.actor ?? null,
  at: new Date().toISOString(),
})

/** The claim a parcel has open now, or none: what the delivery steps refuse to run past. */
export async function openClaimOf(ctx: Ctx, shipmentId: unknown) {
  return (await ours(ctx, 'stock.ShipmentClaim', { openShipmentId: String(shipmentId) }))[0] ?? null
}

async function claimIn(ctx: Ctx, id: unknown, states: readonly string[], expectedRevision?: unknown) {
  const claim = (await ours(ctx, 'stock.ShipmentClaim', { id }))[0]
  if (!claim) return refuse('id', 'claimMissing')
  if (expectedRevision !== undefined && Number(expectedRevision) !== Number(claim.revision))
    refuse('expectedRevision', 'deliveryChanged')
  if (!states.includes(String(claim.state))) refuse('id', 'claimState')
  return claim
}
async function writeClaim(ctx: Ctx, claim: Row, patch: Row) {
  const done = await ctx.db.compareAndSet(
    'stock.ShipmentClaim',
    { id: claim.id },
    { state: claim.state, revision: claim.revision },
    { ...patch, revision: Number(claim.revision) + 1 },
  )
  if (!matched(done)) refuse('id', 'deliveryChanged')
}
/** The parcel's revision moves with its claim, so a page open on the parcel before it reloads first. */
async function markShipment(ctx: Ctx, shipment: Row, claimId: string | null) {
  const done = await ctx.db.compareAndSet(
    'stock.Shipment',
    { id: shipment.id },
    { state: shipment.state, revision: shipment.revision },
    { claimId, revision: Number(shipment.revision) + 1 },
  )
  if (!matched(done)) refuse('id', 'deliveryChanged')
}

/**
 * Opens a claim on a parcel the carrier holds or failed to deliver. The parcel's state does not change; its
 * advance is copied as it stands, with the entry that holds it. A retry with the same request returns the claim.
 */
export async function openShipmentClaimHandler(ctx: Ctx, args: Row) {
  return run(() =>
    ctx.tx(async (tx) => {
      const requestId = textOf(args.requestId, 'requestId', 120)
      const signature = signatureOf(args)
      const prior = (await ours(tx, 'stock.ShipmentClaim', { requestId }))[0]
      if (prior) {
        if (prior.signature !== signature) refuse('requestId', 'claimReused')
        return { ok: true, id: prior.id, duplicate: true }
      }
      const shipment = (await ours(tx, 'stock.Shipment', { id: args.id }))[0]
      if (!shipment) return refuse('id', 'shipmentMissing')
      if (args.expectedRevision !== undefined && Number(args.expectedRevision) !== Number(shipment.revision))
        refuse('expectedRevision', 'deliveryChanged')
      if (!CLAIMABLE.includes(String(shipment.state)) || !shipment.handedDate) refuse('id', 'claimShipment')
      if (shipment.claimId || (await openClaimOf(tx, shipment.id))) refuse('id', 'claimOpen')
      const scale = await scaleFor(tx)
      const kind = oneOf(args.kind, CLAIM_KINDS, 'kind')
      const description = textOf(args.description, 'description', 2000)
      const liability = oneOf(args.liability ?? 'undetermined', CLAIM_LIABILITIES, 'liability')
      const claimAmount = amountOf(args.claimAmount, scale, 'claimAmount')
      // The person reporting handles it unless someone else is named; a reporter outside the company is not.
      const handlerId = String(args.handlerId ?? '').trim()
        ? await handlerOf(tx, args.handlerId)
        : tx.actor && (await warehousePeople(tx, [String(tx.actor)])).length
          ? String(tx.actor)
          : null
      // The advance stands where handover put it; a mode correction before the claim already reposted it.
      const advanced =
        shipment.codMode === 'advance' && shipment.advanceEntryId
          ? moneyMinor(shipment.advanceAmount ?? shipment.cod, scale)
          : 0n
      const id = `shipment-claim:${requestId}`
      const company = (await tx.db.select('company.Company', { id: tx.scope.company }))[0]
      await tx.db.insert('stock.ShipmentClaim', {
        id,
        shipmentId: shipment.id,
        openShipmentId: shipment.id,
        kind,
        state: 'open',
        description,
        liability,
        claimAmount: minorText(claimAmount, scale),
        agreedAmount: null,
        handlerId,
        carrierReference: textOf(args.carrierReference, 'carrierReference', 120, false) || null,
        advanceAmount: minorText(advanced, scale),
        advanceEntryId: advanced > 0n ? shipment.advanceEntryId : null,
        evidence: [],
        reportedDate: await companyCivilDate(tx),
        history: [step(tx, 'open', null, 'open')],
        requestId,
        signature,
        currency: company?.currency ?? null,
        revision: 0,
        createdAt: new Date().toISOString(),
        createdBy: tx.actor ?? null,
      })
      await markShipment(tx, shipment, id)
      return { ok: true, id }
    }),
  )
}

/** Changes what the claim says, who handles it and what it asks while the carrier has not answered. */
export async function saveShipmentClaimHandler(ctx: Ctx, args: Row) {
  return run(() =>
    ctx.tx(async (tx) => {
      const claim = await claimIn(tx, args.id, EDITABLE, args.expectedRevision)
      const scale = await scaleFor(tx)
      const next: Row = {
        kind: args.kind === undefined ? claim.kind : oneOf(args.kind, CLAIM_KINDS, 'kind'),
        description:
          args.description === undefined ? claim.description : textOf(args.description, 'description', 2000),
        liability:
          args.liability === undefined
            ? claim.liability
            : oneOf(args.liability, CLAIM_LIABILITIES, 'liability'),
        claimAmount:
          args.claimAmount === undefined
            ? claim.claimAmount
            : minorText(amountOf(args.claimAmount, scale, 'claimAmount'), scale),
        handlerId: args.handlerId === undefined ? claim.handlerId : await handlerOf(tx, args.handlerId),
        carrierReference:
          args.carrierReference === undefined
            ? claim.carrierReference
            : textOf(args.carrierReference, 'carrierReference', 120, false) || null,
      }
      const changed = Object.keys(next).filter((key) => String(next[key] ?? '') !== String(claim[key] ?? ''))
      if (!changed.length) return { ok: true, id: claim.id, duplicate: true }
      await writeClaim(tx, claim, {
        ...next,
        history: [
          ...(claim.history as Row[]),
          { ...step(tx, 'edit', claim.state as string, claim.state as string), changed },
        ],
      })
      return { ok: true, id: claim.id }
    }),
  )
}

/** Whether this deployment keeps books the acceptance must post to. */
const keepsBooks = (ctx: Ctx) =>
  Boolean(ctx.manifest.models['account.Move'] && ctx.manifest.models['sale.CollectionLock'])

/**
 * What the goods cost and which accounts hold that cost now: the debit side of the delivery's stock entry
 * (cost of goods, 632) when stock posted it, otherwise the goods account (156) at the layers' value.
 */
async function costOf(tx: Ctx, pickingId: unknown, setting: Row, scale: number) {
  const held = new Map<string, bigint>()
  const add = (account: string, amount: bigint) => held.set(account, (held.get(account) ?? 0n) + amount)
  const layers = (await ours(tx, 'stock.ValuationLayer', { pickingId: String(pickingId) })).filter(
    (row) => row.kind === 'delivery',
  )
  for (const moveId of new Set(layers.map((row) => row.accountMoveId).filter(Boolean)))
    for (const line of await tx.db.select('account.MoveLine', { moveId }))
      if (moneyMinor(line.debit, scale) > 0n) add(String(line.accountId), moneyMinor(line.debit, scale))
  for (const layer of layers.filter((row) => !row.accountMoveId)) {
    const value = moneyMinor(layer.value, scale)
    add(String(setting.valuationAccountId), value < 0n ? -value : value)
  }
  return held
}

/**
 * #2338 T-12, the owner's decision of 22-11-2026. An accepted claim posts, once and in the company's stock journal:
 * (a) the goods' cost moves to 1381 out of the account holding it; the carrier owes the agreed X on 1388 against
 *     1381; cost beyond X is a loss (811), X beyond cost is income (711);
 * (b) the driver's advance owed back to the carrier (3388) offsets the compensation (1388) by the smaller of the
 *     two; what is left stays on 1388 or 3388 for the carrier's statement.
 * The customer's receivable is untouched: the order was never delivered. Any missing account refuses first.
 */
async function postCompensation(tx: Ctx, claim: Row, agreed: bigint, scale: number, date: string) {
  const setting = await stockJournalSetting(tx)
  const missing = !setting?.valuationAccountId
    ? 'journalId'
    : CLAIM_ACCOUNT_FIELDS.find((field) => !setting[field])
  if (missing) refuse(missing, 'claimAccounting')
  for (const field of CLAIM_ACCOUNT_FIELDS) {
    const account = (await ours(tx, 'account.Account', { id: setting![field] }))[0]
    if (!account || account.active === false) refuse(field, 'claimAccounting')
  }
  const shipment = (await ours(tx, 'stock.Shipment', { id: claim.shipmentId }))[0]
  const carrier = shipment && (await ours(tx, 'stock.Carrier', { id: shipment.carrierId }))[0]
  if (!carrier?.partnerId) return refuse('id', 'claimAccounting')
  const partner = carrier.partnerId
  const held = await costOf(tx, shipment!.pickingId, setting!, scale)
  const cost = [...held.values()].reduce((sum, amount) => sum + amount, 0n)
  const clearing = setting!.claimClearingAccountId
  const owed = setting!.claimReceivableAccountId
  const ref = String(shipment!.trackingCode ?? shipment!.name)
  const covered = agreed < cost ? agreed : cost
  const compensationEntryId = await postCollectionEntry(
    tx,
    { id: `${claim.id}:compensation`, journalId: setting!.journalId, date, ref, sourceModule: 'stock' },
    [
      ...[...held].map(([account, amount]) => ({ amount, debit: clearing, credit: account })),
      { amount: covered, debit: owed, credit: clearing, debitPartner: partner },
      { amount: agreed - covered, debit: owed, credit: setting!.claimGainAccountId, debitPartner: partner },
      { amount: cost - covered, debit: setting!.claimLossAccountId, credit: clearing },
    ],
  )
  // The advance stands as the claim copied it: an open claim refuses the return that would refund it.
  const advanced = claim.advanceEntryId ? moneyMinor(claim.advanceAmount, scale) : 0n
  const offset = advanced < agreed ? advanced : agreed
  let offsetEntryId: string | null = null
  if (offset > 0n) {
    const advanceLine = (await tx.db.select('account.MoveLine', { moveId: claim.advanceEntryId })).find(
      (line) => moneyMinor(line.credit, scale) > 0n,
    )
    if (!advanceLine) return refuse('id', 'claimAccounting')
    offsetEntryId = await postCollectionEntry(
      tx,
      { id: `${claim.id}:offset`, journalId: setting!.journalId, date, ref, sourceModule: 'stock' },
      [
        {
          amount: offset,
          debit: advanceLine.accountId,
          credit: owed,
          debitPartner: partner,
          creditPartner: partner,
        },
      ],
    )
  }
  return { costAmount: minorText(cost, scale), compensationEntryId, offsetEntryId }
}

/**
 * Moves a claim on: sent to the carrier (its claim number), the carrier's answer, or withdrawn because the parcel
 * turned up. Accepting records what the carrier agreed to pay; rejecting and withdrawing need a reason. A rejection
 * or a withdrawal frees the parcel, so the ordinary delivery or return settles it (the carrier answers for nothing);
 * an accepted claim keeps the parcel and posts the compensation, which offsets the advance.
 */
export async function moveShipmentClaimHandler(ctx: Ctx, args: Row) {
  // Accepting posts, so it takes the collection gate and joins the accounting stages to the claim's transaction.
  const posting = args.to === 'accepted' && keepsBooks(ctx)
  const command = (body: (tx: Ctx) => Promise<Row>) =>
    posting ? collectionCommand(ctx, (tx) => joinAccountingTransaction(tx, body)) : ctx.tx(body)
  return run(() =>
    command(async (tx) => {
      const to = oneOf(args.to, Object.keys(MOVES), 'to')
      const current = (await ours(tx, 'stock.ShipmentClaim', { id: args.id }))[0]
      if (current?.state === to) {
        // A claim accepted before acceptance posted settles on the next accept; a settled one is a retry.
        if (!posting || current.compensationEntryId) return { ok: true, id: current.id, duplicate: true }
        const scale = await scaleFor(tx)
        const settled = await postCompensation(
          tx,
          current,
          moneyMinor(current.agreedAmount, scale),
          scale,
          await companyCivilDate(tx),
        )
        await writeClaim(tx, current, {
          ...settled,
          history: [...(current.history as Row[]), step(tx, 'compensate', to, to)],
        })
        return { ok: true, id: current.id }
      }
      const claim = await claimIn(tx, args.id, MOVES[to]!, args.expectedRevision)
      const scale = await scaleFor(tx)
      const today = await companyCivilDate(tx)
      const patch: Row = {
        state: to,
        history: [...(claim.history as Row[]), step(tx, to, String(claim.state), to)],
      }
      if (to === 'submitted') {
        patch.carrierReference = textOf(
          args.carrierReference ?? claim.carrierReference,
          'carrierReference',
          120,
        )
        patch.submittedDate = today
      }
      if (to === 'accepted') {
        const agreed = amountOf(args.agreedAmount, scale, 'agreedAmount')
        if (agreed > moneyMinor(claim.claimAmount, scale)) refuse('agreedAmount', 'claimAgreed')
        patch.agreedAmount = minorText(agreed, scale)
        patch.decidedDate = today
        patch.decisionNote = textOf(args.note, 'note', 1000, false) || null
        patch.liability = 'carrier'
        if (posting) Object.assign(patch, await postCompensation(tx, claim, agreed, scale, today))
      }
      if (to === 'rejected') {
        patch.decidedDate = today
        patch.decisionNote = textOf(args.note, 'note', 1000)
        patch.openShipmentId = null
      }
      if (to === 'withdrawn') {
        patch.withdrawnDate = today
        patch.withdrawReason = textOf(args.note, 'note', 1000)
        patch.openShipmentId = null
      }
      await writeClaim(tx, claim, patch)
      if (to === 'withdrawn' || to === 'rejected') {
        const shipment = (await ours(tx, 'stock.Shipment', { id: claim.shipmentId }))[0]
        if (shipment?.claimId === claim.id) await markShipment(tx, shipment, null)
      }
      return { ok: true, id: claim.id }
    }),
  )
}

/** Adds a private file the claim's upload stored: a photo, the carrier's report, a signed statement. */
export async function attachShipmentClaimEvidenceHandler(ctx: Ctx, args: Row) {
  return run(() =>
    ctx.tx(async (tx) => {
      const claim = await claimIn(tx, args.id, EDITABLE)
      const evidence = (claim.evidence as string[] | null) ?? []
      const attachmentId = String(args.attachmentId)
      if (evidence.includes(attachmentId)) return { ok: true, id: claim.id, duplicate: true }
      if (evidence.length >= MAX_EVIDENCE) refuse('attachmentId', 'claimEvidenceFull')
      const file = (await ours(tx, 'storage.Attachment', { id: attachmentId }))[0]
      if (
        file?.resModel !== 'stock.ShipmentClaim' ||
        file.resId !== claim.id ||
        file.public === true ||
        !EVIDENCE_TYPES.includes(String(file.mimetype))
      )
        refuse('attachmentId', 'claimEvidence')
      await writeClaim(tx, claim, {
        evidence: [...evidence, attachmentId],
        history: [
          ...(claim.history as Row[]),
          step(tx, 'evidence', String(claim.state), String(claim.state)),
        ],
      })
      return { ok: true, id: claim.id }
    }),
  )
}

/** One evidence file of a claim the reader may read, so the page can serve it without opening every file. */
export async function getShipmentClaimEvidenceHandler(ctx: Ctx, args: Row) {
  const claim = (await ours(ctx, 'stock.ShipmentClaim', { id: args.id }))[0]
  const attachmentId = String(args.attachmentId)
  if (!claim || !((claim.evidence as string[] | null) ?? []).includes(attachmentId))
    return { attachment: null }
  const file = (await ours(ctx, 'storage.Attachment', { id: attachmentId }))[0]
  return {
    attachment: file && file.resModel === 'stock.ShipmentClaim' && file.resId === claim.id ? file : null,
  }
}

/** A parcel's claims, the open one first and then newest first, with who handles them and the evidence's names. */
export async function shipmentClaimsOf(ctx: Ctx, shipmentId: unknown) {
  // The open claim first, then newest first; ids break ties of claims made in the same instant.
  const claims = (await ours(ctx, 'stock.ShipmentClaim', { shipmentId: String(shipmentId) })).sort(
    (a, b) =>
      Number(Boolean(b.openShipmentId)) - Number(Boolean(a.openShipmentId)) ||
      String(b.createdAt).localeCompare(String(a.createdAt)) ||
      String(b.id).localeCompare(String(a.id)),
  )
  if (!claims.length) return []
  const handlers = new Map(
    (
      await warehousePeople(ctx, [
        ...new Set(claims.map((row) => String(row.handlerId ?? '')).filter(Boolean)),
      ])
    ).map((row) => [row.id, row.name]),
  )
  const files = new Map<string, Row>()
  for (const claim of claims)
    for (const row of await ours(ctx, 'storage.Attachment', {
      resModel: 'stock.ShipmentClaim',
      resId: claim.id,
    }))
      files.set(String(row.id), row)
  const entries = new Map<string, Row>()
  const ENTRY_FIELDS = ['advanceEntryId', 'compensationEntryId', 'offsetEntryId'] as const
  if (ctx.manifest.models['account.Move'])
    for (const id of new Set(
      claims.flatMap((row) => ENTRY_FIELDS.map((field) => row[field])).filter(Boolean),
    ))
      for (const move of await ctx.db.select('account.Move', { id })) entries.set(String(move.id), move)
  const entryOf = (id: unknown) =>
    entries.has(String(id)) ? { id, name: entries.get(String(id))!.name } : null
  return claims.map((claim) => ({
    ...claim,
    advanceEntry: entryOf(claim.advanceEntryId),
    compensationEntry: entryOf(claim.compensationEntryId),
    offsetEntry: entryOf(claim.offsetEntryId),
    handlerName: claim.handlerId ? (handlers.get(String(claim.handlerId)) ?? null) : null,
    evidence: ((claim.evidence as string[] | null) ?? [])
      .map((id) => files.get(id))
      .filter((file): file is Row => Boolean(file))
      .map((file) => ({ id: file.id, name: file.name, mimetype: file.mimetype })),
  }))
}

const READ = [
  'read:stock.ShipmentClaim',
  'read:stock.Shipment',
  'read:storage.Attachment',
  'read:company.Company',
  'read:user.Membership',
  'read:user.User',
]
const WRITE = [...READ, 'write:stock.ShipmentClaim', 'write:stock.Shipment']
// Accepting posts the compensation through the collection ledger.
const POSTING = [
  ...new Set([
    ...WRITE,
    ...COLLECTION_LEDGER_EFFECTS,
    'read:stock.AccountingSetting',
    'read:stock.ValuationLayer',
    'read:stock.Carrier',
  ]),
]
const OUTPUT = { ok: 'bool', id: 'id?', duplicate: 'bool?', errors: 'json?' } as const

export const shipmentClaimFunctions: Record<string, FnSpec> = {
  openShipmentClaim: defineFn({
    input: {
      id: 'id',
      requestId: 'text',
      expectedRevision: 'int?',
      kind: 'text',
      description: 'text',
      liability: 'text?',
      claimAmount: 'text',
      handlerId: 'text?',
      carrierReference: 'text?',
    },
    output: OUTPUT,
    effects: WRITE,
    idempotent: true,
    handler: openShipmentClaimHandler,
  }),
  saveShipmentClaim: defineFn({
    input: {
      id: 'id',
      expectedRevision: 'int?',
      kind: 'text?',
      description: 'text?',
      liability: 'text?',
      claimAmount: 'text?',
      handlerId: 'text?',
      carrierReference: 'text?',
    },
    output: OUTPUT,
    effects: WRITE,
    idempotent: true,
    handler: saveShipmentClaimHandler,
  }),
  moveShipmentClaim: defineFn({
    input: {
      id: 'id',
      expectedRevision: 'int?',
      to: 'text',
      carrierReference: 'text?',
      agreedAmount: 'text?',
      note: 'text?',
    },
    output: OUTPUT,
    effects: POSTING,
    idempotent: true,
    handler: moveShipmentClaimHandler,
  }),
  attachShipmentClaimEvidence: defineFn({
    input: { id: 'id', attachmentId: 'id' },
    output: OUTPUT,
    effects: WRITE,
    idempotent: true,
    handler: attachShipmentClaimEvidenceHandler,
  }),
  getShipmentClaimEvidence: defineFn({
    input: { id: 'id', attachmentId: 'id' },
    effects: READ,
    handler: getShipmentClaimEvidenceHandler,
  }),
}
