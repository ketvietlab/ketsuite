import { and, defineFn, deleteFrom, eq, from, inArray } from '@ketvietlab/ketjs'
import type { Ctx, FnSpec, Row } from '@ketvietlab/ketjs'
import { functions as stockFunctions } from '../../stock/functions.ts'
import { quantityText } from '../../stock/quantity-text.ts'
import { InventoryRefused } from '../../stock/inventory-validation.ts'
import { completeIssueBelowZero } from '../../stock/functions/pickings.ts'
import { lotAvailable } from '../../stock/lot-policy.ts'
import { resizeMoveDemand } from '../../stock/move-demand.ts'
import { moneyMinor, scaleFor, share, units } from '../../stock/valuation.ts'
import { minorText } from '../../account/money.ts'
import { templateForProduct } from '../quality.ts'
import {
  RECORDING_EFFECTS,
  REPORT_EFFECTS,
  countedPiecesOf,
  type LineChanges,
  recordingOf,
  reporterOf,
  writeReport,
} from './recording.ts'

import {
  type InputRow,
  atomically,
  backflushes,
  now,
  clean,
  issue,
  invalid,
  exact,
  bomState,
  company,
  ours,
  effectsOf,
  productUnit,
  productionDetail,
  transition,
  confirmEffects,
  shortagesOf,
  consumeEffects,
  type ConsumptionEntry,
  consumptionOf,
  outputEffects,
  UNIT,
  costEffects,
  provisionalCost,
  bookTransfer,
  scrapLocationOf,
  settleEffects,
  operatorPicker,
  closeRecorded,
  lotDay,
  nextRecordOf,
  draftPlanOf,
  plannedLines,
  writePlan,
  lineDemand,
  PLAN_EFFECTS,
  type PlannedLine,
} from './shared.ts'
import { madeToOrderWithoutBom } from './make-to-order.ts'
import { effectiveFunctionKeys } from '../../user/authorization.ts'

export const listProductionsHandler = async (ctx: Ctx, args: InputRow) =>
  (await ours(ctx, 'manufacturing.Production'))
    .filter(
      (row) =>
        (!args.state || row.state === args.state) && (!args.productId || row.productId === args.productId),
    )
    .sort((a, b) => String(b.scheduledStart).localeCompare(String(a.scheduledStart)))

export const productionQueueHandler = async (ctx: Ctx) => {
  const RANK: Record<string, number> = {
    in_progress: 0,
    to_close: 0,
    confirmed: 1,
    draft: 2,
    done: 3,
    cancelled: 4,
  }
  const productions = (await ours(ctx, 'manufacturing.Production')).sort(
    (a, b) =>
      (RANK[String(a.state)] ?? 5) - (RANK[String(b.state)] ?? 5) ||
      Number(b.priority ?? 0) - Number(a.priority ?? 0) ||
      String(a.scheduledStart ?? '').localeCompare(String(b.scheduledStart ?? '')) ||
      String(a.name).localeCompare(String(b.name)),
  )
  const internal = new Set(
    (await ours(ctx, 'stock.Location'))
      .filter((row) => row.usage === 'internal')
      .map((row) => String(row.id)),
  )
  const onHand = new Map<string, number>()
  for (const quant of await ours(ctx, 'stock.Quant'))
    if (internal.has(String(quant.locationId)))
      onHand.set(String(quant.productId), (onHand.get(String(quant.productId)) ?? 0) + Number(quant.quantity))
  const moves = await ours(ctx, 'stock.Move')
  const open = (move: Row) => !['draft', 'done', 'cancel'].includes(String(move.state))
  // Receipts on their way: open moves into stock from outside it.
  const incoming = new Map<string, number>()
  for (const move of moves)
    if (open(move) && internal.has(String(move.locationDestId)) && !internal.has(String(move.locationId)))
      incoming.set(
        String(move.productId),
        (incoming.get(String(move.productId)) ?? 0) + Number(move.productUomQty),
      )
  const movesById = new Map(moves.map((move) => [String(move.id), move]))
  // The links of the orders that take stock, read once for the whole queue rather than once per
  // order; a closed order's are never read, so the read does not grow with the history (T-16).
  const linksOf = new Map<string, Row[]>()
  const taking = productions
    .filter((production) => ['in_progress', 'to_close', 'confirmed'].includes(String(production.state)))
    .map((production) => String(production.id))
  const PM = ctx.table('manufacturing.ProductionMove')
  for (const link of taking.length
    ? ((await ctx.db.all(
        from(PM).where(and(eq(PM.companyId, company(ctx)), inArray(PM.productionId, taking))),
      )) as Row[])
    : []) {
    const key = String(link.productionId)
    linksOf.set(key, [...(linksOf.get(key) ?? []), link])
  }
  const needOf = async (production: Row): Promise<Map<string, number>> => {
    const need = new Map<string, number>()
    const add = (productId: unknown, quantity: number) =>
      need.set(String(productId), (need.get(String(productId)) ?? 0) + quantity)
    if (production.state === 'draft') {
      const bom = (await ours(ctx, 'manufacturing.Bom', { id: production.bomId }))[0]
      if (!bom) return need
      const factor = Number(production.productQty) / Number(bom.productQty)
      for (const line of await ours(ctx, 'manufacturing.BomLine', { bomId: bom.id }))
        add(line.productId, Number(line.productQty) * (1 + Number(line.lossPercent ?? 0) / 100) * factor)
      return need
    }
    for (const link of linksOf.get(String(production.id)) ?? []) {
      if (link.kind !== 'component') continue
      const move = movesById.get(String(link.moveId))
      if (move && open(move)) add(move.productId, Number(move.productUomQty))
    }
    return need
  }
  const pool = new Map(onHand)
  const coming = new Map(incoming)
  const rows: Row[] = []
  for (const production of productions) {
    const state = String(production.state)
    if (!['in_progress', 'to_close', 'confirmed', 'draft'].includes(state)) {
      rows.push({ ...production, material: null, shortages: [] })
      continue
    }
    const takes = state !== 'draft'
    let material = 'ready'
    const shortages: Row[] = []
    for (const [productId, need] of await needOf(production)) {
      const have = pool.get(productId) ?? 0
      const arriving = coming.get(productId) ?? 0
      if (have + 1e-9 < need) {
        const covered = have + arriving + 1e-9 >= need
        if (!covered) material = 'short'
        else if (material === 'ready') material = 'waiting'
        shortages.push({
          productId,
          need: exact(need),
          available: exact(Math.max(0, have)),
          incoming: exact(arriving),
        })
      }
      if (takes) {
        pool.set(productId, Math.max(0, have - need))
        coming.set(productId, Math.max(0, arriving - Math.max(0, need - have)))
      }
    }
    // Used below zero (M11): what the order took the source lacked, so it reads as short until it closes.
    const shortUsed =
      takes &&
      (linksOf.get(String(production.id)) ?? []).some(
        (link) => link.kind === 'consumed' && Number(link.short ?? 0) > 1e-9,
      )
    if (shortUsed) material = 'short'
    rows.push({ ...production, material, shortages, shortUsed })
  }
  return rows
}

export const getProductionHandler = async (ctx: Ctx, args: InputRow) => {
  const row = (await ours(ctx, 'manufacturing.Production', { id: args.id }))[0]
  return row ? productionDetail(ctx, row) : null
}

/**
 * An order is made from the BOM named, or with none (M11): its lines are then added as it is made.
 * `bomId: null` asks for no BOM; leaving it out takes the product's BOM in use, if it has one.
 */
export const saveProductionHandler = async (ctx: Ctx, args: InputRow) => {
  const named = clean(args.bomId)
  const bom = named
    ? (await ours(ctx, 'manufacturing.Bom', { id: named }))[0]
    : args.bomId === null || !args.productId
      ? undefined
      : (await ours(ctx, 'manufacturing.Bom', { productId: args.productId })).find(
          (row) => bomState(row) === 'active',
        )
  if (named && (!bom || bom.active === false)) return invalid(issue('bomId', 'manufacturing.error.missing'))
  if (bom && args.productId && String(args.productId) !== String(bom.productId))
    return invalid(issue('bomId', 'manufacturing.error.invalid'))
  const productId = bom ? bom.productId : args.productId
  if (!productId) return invalid(issue('productId', 'manufacturing.error.required'))
  if (!bom) {
    const product = (await ctx.db.select('product.Product', { id: productId }))[0]
    const template = product && (await ctx.db.select('product.Template', { id: product.templateId }))[0]
    if (!product || product.active === false || template?.active === false || template?.type !== 'goods')
      return invalid(issue('productId', 'manufacturing.error.invalid'))
  }
  const converted = await productUnit(ctx, productId, args.productUomId, args.productQty)
  if (!converted) return invalid(issue('productQty', 'manufacturing.error.invalid'))
  // The three locations named, not every location in the tenant.
  const wanted = [args.sourceLocationId, args.productionLocationId, args.destinationLocationId]
    .map((id) => String(id ?? ''))
    .filter(Boolean)
  const L = ctx.table('stock.Location')
  const locations = new Map(
    (wanted.length
      ? ((await ctx.db.all(
          from(L).where(and(eq(L.companyId, company(ctx)), inArray(L.id, wanted))),
        )) as Row[])
      : []
    ).map((location) => [String(location.id), location]),
  )
  const source = locations.get(String(args.sourceLocationId))
  const production = locations.get(String(args.productionLocationId))
  const destination = locations.get(String(args.destinationLocationId))
  if (!source || !['internal', 'transit'].includes(String(source.usage)))
    return invalid(issue('sourceLocationId', 'manufacturing.error.invalid'))
  if (production?.usage !== 'production')
    return invalid(issue('productionLocationId', 'manufacturing.error.invalid'))
  if (!destination || !['internal', 'transit'].includes(String(destination.usage)))
    return invalid(issue('destinationLocationId', 'manufacturing.error.invalid'))
  if (!clean(args.name)) return invalid(issue('name', 'manufacturing.error.required'))
  const id = String(args.id)
  const existing = (await ours(ctx, 'manufacturing.Production', { id }))[0]
  if (existing && existing.state !== 'draft') return invalid(issue('state', 'manufacturing.error.state'))
  if (existing && Number(existing.version) !== Number(args.version))
    return invalid(issue('version', 'manufacturing.error.version'))
  // Two orders may not share a name, and the check has to look past this
  // row: an edit that keeps its own name is not a clash with itself.
  if (
    (await ours(ctx, 'manufacturing.Production', { name: clean(args.name) })).some(
      (row) => String(row.id) !== id,
    )
  )
    return invalid(issue('name', 'manufacturing.error.invalid'))
  // What was typed for the draft (M11), checked before anything is written.
  const planned = Array.isArray(args.plan)
    ? await plannedLines(ctx, { productId }, args.plan as InputRow[])
    : null
  if (planned && !planned.ok) return { ok: false, errors: planned.errors }
  // Materials typed for one product are not another's: a draft made of another product starts over.
  const plan = planned?.lines ?? (existing && String(existing.productId) !== String(productId) ? [] : null)
  const version = existing ? Number(existing.version) + 1 : 1
  const values = {
    name: clean(args.name),
    bomId: bom?.id ?? null,
    productId,
    productQty: quantityText(converted.quantity),
    productUomId: converted.uomId,
    quantityProduced: '0',
    sourceLocationId: args.sourceLocationId,
    productionLocationId: args.productionLocationId,
    destinationLocationId: args.destinationLocationId,
    rawPickingId: null,
    outputPickingId: null,
    state: 'draft',
    scheduledStart: args.scheduledStart,
    scheduledFinish: args.scheduledFinish ?? null,
    startedAt: null,
    finishedAt: null,
    origin: clean(args.origin) || null,
    priority: args.priority == null ? (existing?.priority ?? null) : Number(args.priority),
    version,
  }
  if (existing) {
    await ctx.tx(async (tx) => {
      await tx.db.update('manufacturing.Production', { id }, values)
      if (plan) await writePlan(tx, id, plan)
    })
    return { ok: true, id, version }
  }
  // Two operators pressing create, or a browser resubmitting the form, both
  // read no existing row. The primary key settles it and the loser answers
  // ok — which is what `idempotent` promises and a thrown constraint is not.
  const inserted = await ctx.db.insertIfAbsent('manufacturing.Production', { id, ...values })
  if (!('dryRun' in inserted) && !inserted.inserted) {
    const winner = (await ours(ctx, 'manufacturing.Production', { id }))[0]
    return { ok: true, id, version: Number(winner?.version ?? version) }
  }
  if (plan?.length) await writePlan(ctx, id, plan)
  return { ok: true, id, version }
}

export const confirmProductionHandler = async (ctx: Ctx, args: InputRow) => {
  const production = (await ours(ctx, 'manufacturing.Production', { id: args.id }))[0]
  if (!production) return invalid(issue('id', 'manufacturing.error.missing'))
  if (production.state !== 'draft')
    return ['confirmed', 'in_progress', 'done'].includes(String(production.state))
      ? {
          ok: true,
          id: production.id,
          version: production.version,
          // Asked, not assumed. This is also the path a retry takes when
          // the first confirm committed and then failed to reserve, so it
          // is where the reservation finally happens.
          shortages: await shortagesOf(ctx, production.rawPickingId),
        }
      : invalid(issue('state', 'manufacturing.error.state'))
  if (Number(production.version) !== Number(args.version))
    return invalid(issue('version', 'manufacturing.error.version'))
  const bom = production.bomId ? (await ours(ctx, 'manufacturing.Bom', { id: production.bomId }))[0] : null
  if (production.bomId && (!bom || bom.active === false))
    return invalid(issue('bomId', 'manufacturing.error.missing'))
  // What the order is made of (M11): the materials posted with the confirmation, else those typed
  // for the draft, else what its BOM asks. An order without a BOM and none of them confirms with no
  // lines, and its lines are added as it is made.
  const posted = Array.isArray(args.plan)
    ? await plannedLines(ctx, production, args.plan as InputRow[])
    : null
  if (posted && !posted.ok) return { ok: false, errors: posted.errors }
  const plan = posted ? { lines: posted.lines, saved: true } : await draftPlanOf(ctx, production)
  // The order's BOM is in use: one archived since was refused above.
  const updateBom = args.updateBom === true && bom !== null && plan.saved
  if (updateBom && !(await mayEditBoms(ctx)))
    return invalid(issue('updateBom', 'manufacturing.error.bomEditDenied'))
  const partsOf = async (model: string) =>
    bom
      ? (await ours(ctx, model, { bomId: bom.id })).sort((a, b) => Number(a.sequence) - Number(b.sequence))
      : []
  const bomLines = await partsOf('manufacturing.BomLine')
  const byproducts = await partsOf('manufacturing.Byproduct')
  const operations = await partsOf('manufacturing.Operation')
  const factor = bom ? Number(production.productQty) / Number(bom.productQty) : 1
  // Each line's demand, loss included. Lines the BOM gave keep its ids, so their moves read as before.
  const lines = plan.lines.map((line, index) => ({
    key: plan.saved ? `plan-${index + 1}` : String(line.lineId),
    productId: line.productId,
    productUomId: line.uomId,
    demand: line.quantity,
    sequence: plan.saved ? (index + 1) * 10 : Number(bomLines[index]?.sequence ?? (index + 1) * 10),
  }))
  // A product without a BOM in use keeps what its order was confirmed with as its BOM (M11).
  const savedBomId =
    !bom &&
    lines.length &&
    !(await ours(ctx, 'manufacturing.Bom', { productId: production.productId })).some(
      (row) => row.active !== false && bomState(row) === 'active',
    )
      ? `${String(production.id)}:bom`
      : null
  const rawPickingId = `${String(production.id)}:components`
  const outputPickingId = `${String(production.id)}:outputs`
  const rawTypeId = `${company(ctx)}:manufacturing:components`
  const outputTypeId = `${company(ctx)}:manufacturing:outputs`
  await ctx.tx(async (tx) => {
    const claimed = await transition(
      tx,
      'manufacturing.Production',
      production,
      Number(args.version),
      'draft',
      { state: 'confirmed', rawPickingId, outputPickingId, ...(savedBomId ? { bomId: savedBomId } : {}) },
    )
    if (!claimed) throw new Error('manufacturing production changed during confirmation')
    if (savedBomId) await saveBomFromOrder(tx, production, savedBomId, plan.lines)
    else if (updateBom) await rewriteBomFromOrder(tx, bom!, bomLines, factor, plan.lines)
    // Typed for the draft only: from here its lines are the order's own.
    await writePlan(tx, String(production.id), [])
    await tx.db.insertIfAbsent('stock.PickingType', {
      id: rawTypeId,
      name: 'Manufacturing Components',
      code: 'internal',
      warehouseId: null,
      defaultLocationSrcId: null,
      defaultLocationDestId: null,
      createBackorder: 'never',
      active: true,
    })
    await tx.db.insertIfAbsent('stock.PickingType', {
      id: outputTypeId,
      name: 'Manufacturing Outputs',
      code: 'internal',
      warehouseId: null,
      defaultLocationSrcId: null,
      defaultLocationDestId: null,
      createBackorder: 'never',
      active: true,
    })
    await stockFunctions.createPicking!.handler(tx, {
      id: rawPickingId,
      name: `${String(production.name)} · Components`,
      pickingTypeId: rawTypeId,
      locationId: production.sourceLocationId,
      locationDestId: production.productionLocationId,
      moveType: 'one',
      scheduledDate: production.scheduledStart,
    })
    await stockFunctions.createPicking!.handler(tx, {
      id: outputPickingId,
      name: `${String(production.name)} · Outputs`,
      pickingTypeId: outputTypeId,
      locationId: production.productionLocationId,
      locationDestId: production.destinationLocationId,
      moveType: 'direct',
      scheduledDate: production.scheduledFinish ?? production.scheduledStart,
    })
    for (const [index, line] of lines.entries()) {
      const moveId = `${String(production.id)}:raw:${line.key}`
      await stockFunctions.addMove!.handler(tx, {
        id: moveId,
        name: `${String(production.name)} · component ${index + 1}`,
        pickingId: rawPickingId,
        productId: line.productId,
        productUomId: line.productUomId,
        productUomQty: line.demand,
        origin: String(production.name),
      })
      await tx.db.insertIfAbsent('manufacturing.ProductionMove', {
        id: `${String(production.id)}:move:raw:${line.key}`,
        productionId: production.id,
        moveId,
        kind: 'component',
        sequence: line.sequence,
        demand: line.demand,
      })
    }
    const finishedMoveId = `${String(production.id)}:finished`
    await stockFunctions.addMove!.handler(tx, {
      id: finishedMoveId,
      name: `${String(production.name)} · finished product`,
      pickingId: outputPickingId,
      productId: production.productId,
      productUomId: production.productUomId,
      productUomQty: production.productQty,
      origin: String(production.name),
    })
    await tx.db.insertIfAbsent('manufacturing.ProductionMove', {
      id: `${String(production.id)}:move:finished`,
      productionId: production.id,
      moveId: finishedMoveId,
      kind: 'finished',
      sequence: 0,
    })
    for (const [index, byproduct] of byproducts.entries()) {
      const moveId = `${String(production.id)}:byproduct:${String(byproduct.id)}`
      await stockFunctions.addMove!.handler(tx, {
        id: moveId,
        name: `${String(production.name)} · by-product ${index + 1}`,
        pickingId: outputPickingId,
        productId: byproduct.productId,
        productUomId: byproduct.productUomId,
        productUomQty: quantityText(Number(byproduct.productQty) * factor),
        origin: String(production.name),
      })
      await tx.db.insertIfAbsent('manufacturing.ProductionMove', {
        id: `${String(production.id)}:move:byproduct:${String(byproduct.id)}`,
        productionId: production.id,
        moveId,
        kind: 'byproduct',
        sequence: Number(byproduct.sequence),
      })
    }
    const operatorFor = await operatorPicker(tx)
    const centers = new Map(
      (await ours(tx, 'manufacturing.WorkCenter')).map((center) => [String(center.id), center]),
    )
    for (const [index, operation] of operations.entries())
      await tx.db.insertIfAbsent('manufacturing.WorkOrder', {
        id: `${String(production.id)}:work:${String(operation.id)}`,
        productionId: production.id,
        operationId: operation.id,
        workCenterId: operation.workCenterId,
        name: operation.name,
        sequence: operation.sequence,
        state: index === 0 ? 'ready' : 'pending',
        durationExpected:
          operation.timeMode === 'quantity'
            ? Math.round(Number(operation.durationExpected) * factor)
            : operation.durationExpected,
        durationActual: 0,
        operatorId: operatorFor(centers.get(String(operation.workCenterId))),
        startedAt: null,
        finishedAt: null,
        version: 1,
      })
    await stockFunctions.confirmPicking!.handler(tx, { id: rawPickingId })
    await stockFunctions.confirmPicking!.handler(tx, { id: outputPickingId })
  })
  // Outside the transaction on purpose: `assignPicking` reserves through
  // `reserveMove`, which opens a transaction of its own, and the framework
  // has no re-entrancy guard.
  return {
    ok: true,
    id: production.id,
    version: Number(args.version) + 1,
    shortages: await shortagesOf(ctx, rawPickingId),
  }
}

/** Whether the reader may edit BOMs; a job, a fixture or a deployment without permissions may. */
const mayEditBoms = async (ctx: Ctx): Promise<boolean> => {
  if (!ctx.actor || !ctx.manifest.permissions.coverageRequired) return true
  const keys = await effectiveFunctionKeys(ctx, ctx.actor)
  return keys === null || keys.includes('manufacturing.saveBom')
}

/**
 * The BOM a product without one keeps from its first order (M11): in use at once, for the order's
 * quantity, its lines what the order was confirmed with, loss included. Who confirms it asked for
 * it and approved it; the company's own review is not asked for yet (owner, 04/12/2026). A product
 * made to order says so on its BOM as well.
 */
const saveBomFromOrder = async (ctx: Ctx, production: Row, id: string, lines: PlannedLine[]) => {
  const at = now()
  await ctx.db.insert('manufacturing.Bom', {
    id,
    code: null,
    productId: production.productId,
    productQty: production.productQty,
    productUomId: production.productUomId,
    type: 'normal',
    active: true,
    version: 1,
    state: 'active',
    familyId: id,
    consumption: 'flexible',
    unitWeight: null,
    weightTolerance: null,
    toOrder: (await madeToOrderWithoutBom(ctx, production.productId)) ? true : null,
    phMin: null,
    phMax: null,
    requestedBy: ctx.actor ?? null,
    requestedAt: at,
    approvedBy: ctx.actor ?? null,
    approvedAt: at,
    reason: null,
  })
  for (const [index, line] of lines.entries())
    await ctx.db.insert('manufacturing.BomLine', {
      id: `${id}:line:${index + 1}`,
      bomId: id,
      productId: line.productId,
      productQty: line.quantity,
      productUomId: line.uomId,
      operationId: null,
      lossPercent: null,
      sequence: (index + 1) * 10,
    })
}

/**
 * The BOM in use rewritten from what an order was confirmed with, when who confirms it asks (M11):
 * under every policy, where it is, its operations and by-products untouched. A line the order left
 * as the BOM asks stays as it was; any other keeps its loss and operation, and its quantity is the
 * order's need brought back to the BOM's quantity before loss.
 */
const rewriteBomFromOrder = async (
  ctx: Ctx,
  bom: Row,
  bomLines: Row[],
  factor: number,
  lines: PlannedLine[],
) => {
  const kept = new Map(bomLines.map((line) => [String(line.productId), line]))
  const L = ctx.table('manufacturing.BomLine')
  await ctx.db.del(deleteFrom(L).where(and(eq(L.companyId, company(ctx)), eq(L.bomId, String(bom.id)))))
  for (const [index, line] of lines.entries()) {
    const old = kept.get(line.productId)
    const same =
      old !== undefined &&
      String(old.productUomId) === line.uomId &&
      exact(lineDemand(old, factor)) === line.quantity
    const loss = Number(old?.lossPercent ?? 0)
    await ctx.db.insert('manufacturing.BomLine', {
      id: old ? String(old.id) : `${String(bom.id)}:line:${crypto.randomUUID()}`,
      bomId: bom.id,
      productId: line.productId,
      productQty: same ? old!.productQty : exact(Number(line.quantity) / factor / (1 + loss / 100)),
      productUomId: line.uomId,
      operationId: old?.operationId ?? null,
      lossPercent: old?.lossPercent ?? null,
      sequence: (index + 1) * 10,
    })
  }
}

export const startProductionHandler = async (ctx: Ctx, args: InputRow) => {
  const row = (await ours(ctx, 'manufacturing.Production', { id: args.id }))[0]
  if (!row) return invalid(issue('id', 'manufacturing.error.missing'))
  if (row.state === 'in_progress') return { ok: true, id: row.id, version: row.version }
  const changed = await transition(ctx, 'manufacturing.Production', row, Number(args.version), 'confirmed', {
    state: 'in_progress',
    startedAt: now(),
  })
  return changed
    ? { ok: true, id: row.id, version: Number(args.version) + 1 }
    : invalid(issue('version', 'manufacturing.error.version'))
}

/**
 * An order's component lines (M11): what its BOM asks and what was used, then the lines added on
 * the order that nothing has been recorded against yet, in the order they were added.
 */
const componentLinesOf = async (ctx: Ctx, productionId: string): Promise<ConsumptionEntry[]> => {
  const lines = await consumptionOf(ctx, productionId)
  const held = new Set(lines.map((line) => line.productId))
  const added = (await ours(ctx, 'manufacturing.AddedComponent', { productionId })).sort(
    (a, b) => Number(a.sequence) - Number(b.sequence),
  )
  for (const row of added)
    if (!held.has(String(row.productId)))
      lines.push({
        productId: String(row.productId),
        uomId: String(row.uomId),
        moveId: null,
        need: '0',
        consumed: '0',
        returned: '0',
        scrapped: '0',
        remaining: '0',
        extra: true,
        short: '0',
        recorded: false,
      })
  return lines
}

/** Nothing of the line was recorded: no use, nothing given back, nothing scrapped, nothing picked. */
const untouched = (line: ConsumptionEntry) =>
  !line.recorded &&
  Number(line.consumed) <= 1e-9 &&
  Number(line.returned) <= 1e-9 &&
  Number(line.scrapped) <= 1e-9

/**
 * Whether an order's lines are fixed (Q18): a line a BOM that warns or blocks gave the order keeps
 * its product, and its use is what the policy judges. Under any policy a line may still be added,
 * needing nothing and judged by nothing, and one nothing was recorded against dropped (Q22). An order
 * made without a BOM, or under a flexible one, may also swap a line's product, and its page starts
 * with what the BOM asks as what was used (M11, M12).
 */
const linesFixed = (bom: Row | undefined) => bom?.consumption === 'warning' || bom?.consumption === 'strict'

/**
 * An order's lines and how its page offers them (M12). `policy` is its BOM's (none without one),
 * `fixed` says its lines stay, and `prefill` says nothing was recorded on an order whose lines are
 * free yet: its page shows what the BOM asks as what was used, to be corrected before recording.
 */
export const getConsumptionHandler = async (ctx: Ctx, args: InputRow) => {
  const id = String(args.id)
  const components = await componentLinesOf(ctx, id)
  const row = (await ours(ctx, 'manufacturing.Production', { id }))[0]
  const bom = row?.bomId ? (await ours(ctx, 'manufacturing.Bom', { id: row.bomId }))[0] : undefined
  const fixed = linesFixed(bom)
  const prefill =
    !fixed &&
    components.every(untouched) &&
    (await ours(ctx, 'manufacturing.ConsumptionReport', { productionId: id })).length === 0
  return { components, policy: bom ? String(bom.consumption ?? 'flexible') : null, fixed, prefill }
}

/**
 * The BOM is where an order's lines start, not a rule (M11). Lines in `removed` are dropped while
 * nothing of them was recorded: a BOM line lets go of what it holds, an added line goes. A posted
 * product the order has no line for is added beside the BOM's, needing nothing. The order's own
 * product never goes into itself. A product already dropped, or added twice, answers as before.
 */
const editComponents = async (
  ctx: Ctx,
  row: Row,
  posted: Row[],
  removedIds: string[],
): Promise<
  | {
      ok: true
      lines: ConsumptionEntry[]
      changes: LineChanges
      apply: () => Promise<{ ok: false; errors: Row[] } | null>
    }
  | { ok: false; errors: Row[] }
> => {
  const productionId = String(row.id)
  const lines = await componentLinesOf(ctx, productionId)
  const byProduct = new Map(lines.map((line) => [line.productId, line]))
  const removed = [...new Set(removedIds.map(String))].filter((id) => byProduct.has(id))
  const nameOf = async (productId: string) => {
    const product = (await ctx.db.select('product.Product', { id: productId }))[0]
    const template = product && (await ctx.db.select('product.Template', { id: product.templateId }))[0]
    return String(template?.name ?? product?.defaultCode ?? productId)
  }
  const errors: Row[] = []
  for (const productId of removed)
    if (!untouched(byProduct.get(productId)!))
      errors.push({
        field: 'components',
        code: 'manufacturing.error.componentUsed',
        params: { product: await nameOf(productId) },
      })
  const additions: Array<{ productId: string; uomId: string }> = []
  for (const input of posted) {
    const productId = String(input.productId ?? '')
    if (byProduct.has(productId) && !removed.includes(productId)) continue
    if (additions.some((entry) => entry.productId === productId)) continue
    const product = productId ? (await ctx.db.select('product.Product', { id: productId }))[0] : undefined
    const template = product && (await ctx.db.select('product.Template', { id: product.templateId }))[0]
    if (
      !product ||
      !template?.uomId ||
      product.active === false ||
      template.active === false ||
      template.type !== 'goods' ||
      productId === String(row.productId)
    ) {
      errors.push({
        field: 'components',
        code: 'manufacturing.error.componentProduct',
        params: { product: product ? await nameOf(productId) : productId },
      })
      continue
    }
    additions.push({ productId, uomId: String(template.uomId) })
  }
  if (errors.length) return { ok: false, errors }
  const changes: LineChanges = {
    removed: removed.map((productId) => ({ productId, uomId: byProduct.get(productId)!.uomId })),
    added: additions,
  }
  if (!removed.length && !additions.length) return { ok: true, lines, changes, apply: async () => null }
  // What the order's lines will be, for the use posted with the change to be judged against.
  const projected: ConsumptionEntry[] = [
    ...lines.filter((line) => !removed.includes(line.productId)),
    ...additions.map(({ productId, uomId }) => ({
      productId,
      uomId,
      moveId: null,
      need: '0',
      consumed: '0',
      returned: '0',
      scrapped: '0',
      remaining: '0',
      extra: true,
      short: '0',
      recorded: false,
    })),
  ]
  const A = ctx.table('manufacturing.AddedComponent')
  const apply = async (): Promise<{ ok: false; errors: Row[] } | null> => {
    const links = await ours(ctx, 'manufacturing.ProductionMove', { productionId })
    const added = await ours(ctx, 'manufacturing.AddedComponent', { productionId })
    try {
      await ctx.tx(async (tx) => {
        for (const productId of removed) {
          for (const link of links.filter((entry) => entry.kind === 'component')) {
            const move = (await ours(tx, 'stock.Move', { id: link.moveId }))[0]
            if (String(move?.productId) !== productId) continue
            if (move && !['done', 'cancel'].includes(String(move.state)))
              await resizeMoveDemand(tx, move.id, 0)
            // Kept, relabelled: the move it made stays traceable to the order that dropped it.
            await tx.db.update('manufacturing.ProductionMove', { id: link.id }, { kind: 'dropped' })
          }
          for (const entry of added.filter((candidate) => String(candidate.productId) === productId))
            await tx.db.del(
              deleteFrom(A).where(and(eq(A.id, String(entry.id)), eq(A.companyId, company(tx)))),
            )
        }
        let sequence = Math.max(0, ...added.map((entry) => Number(entry.sequence)))
        for (const { productId, uomId } of additions)
          await tx.db.insertIfAbsent('manufacturing.AddedComponent', {
            id: `${productionId}:added:${productId}`,
            productionId,
            productId,
            uomId,
            sequence: ++sequence,
          })
      })
    } catch (error) {
      if (error instanceof InventoryRefused) return error.result as { ok: false; errors: Row[] }
      throw error
    }
    return null
  }
  return { ok: true, lines: projected, changes, apply }
}

/**
 * Records use, with any change to the order's lines posted beside it, as one transaction: a record
 * that fails keeps none of the change to the lines either (#2244).
 */
export const consumeProductionHandler = (ctx: Ctx, args: InputRow) =>
  atomically(ctx, (tx) => recordUse(tx, args))

const recordUse = async (ctx: Ctx, args: InputRow) => {
  const row = (await ours(ctx, 'manufacturing.Production', { id: args.id }))[0]
  if (!row) return invalid(issue('id', 'manufacturing.error.missing'))
  if (args.version != null && Number(args.version) !== Number(row.version))
    return invalid(issue('version', 'manufacturing.error.version'))
  if (!['confirmed', 'in_progress'].includes(String(row.state)) || !row.rawPickingId)
    return invalid(issue('state', 'manufacturing.error.state'))
  // Sales records only on the orders of its own sales and names who on the floor reported (M11).
  // Closing takes the rest of what the BOM asks itself: no one records or reports that.
  const backflush = backflushes.has(args)
  const recording = backflush ? ({ may: true, forSale: false } as const) : await recordingOf(ctx, row)
  if (!recording.may) return invalid(issue('id', recording.code))
  const reporter = backflush
    ? ({ ok: true, reportedBy: null } as const)
    : await reporterOf(ctx, recording.forSale, args.reportedBy)
  if (!reporter.ok) return reporter
  const posted = Array.isArray(args.components) ? (args.components as Row[]) : []
  const edited = await editComponents(
    ctx,
    row,
    posted,
    Array.isArray(args.removed) ? (args.removed as unknown[]).map(String) : [],
  )
  if (!edited.ok) return edited
  const bom = (await ours(ctx, 'manufacturing.Bom', { id: row.bomId }))[0]
  const strict = bom?.consumption === 'strict'
  const warning = bom?.consumption === 'warning' && args.confirmOveruse !== true
  let confirmed = false
  const current = new Map(edited.lines.map((entry) => [entry.productId, entry]))
  const nameOf = async (productId: string) => {
    const product = (await ctx.db.select('product.Product', { id: productId }))[0]
    const template = product && (await ctx.db.select('product.Template', { id: product.templateId }))[0]
    return String(template?.name ?? product?.defaultCode ?? productId)
  }
  const trackingOf = async (productId: string) => {
    const product = (await ctx.db.select('product.Product', { id: productId }))[0]
    const template = product && (await ctx.db.select('product.Template', { id: product.templateId }))[0]
    return String(template?.tracking ?? 'none')
  }
  const errors: Array<{ field: string; code: string; params?: Row }> = []
  const increases: Array<{ entry: ConsumptionEntry; delta: number }> = []
  for (const input of posted) {
    const entry = current.get(String(input.productId))
    // Pieces reach here only when no count wrapper turned them into a total: this deployment does
    // not count use in pieces, so the line is refused rather than skipped as if nothing was used.
    if (input.pieces != null && input.pieces !== '' && input.consumed == null) {
      errors.push({ field: 'components', code: 'manufacturing.error.consumePiecesUnsupported' })
      continue
    }
    // A line only added or swapped in posts no total until something of it is used.
    if (entry && input.consumed == null) continue
    const total = Number(input.consumed)
    if (!entry || !Number.isFinite(total) || total < 0) {
      errors.push(issue('components', 'manufacturing.error.invalid'))
      continue
    }
    const delta = total - Number(entry.consumed)
    const params = { product: await nameOf(entry.productId), consumed: entry.consumed, need: entry.need }
    // A line the BOM did not ask for needs nothing, so no use of it is over the BOM.
    const over = !entry.extra && total > Number(entry.need) + 1e-9
    if (delta < -1e-9)
      errors.push({ field: 'components', code: 'manufacturing.error.consumeDecrease', params })
    else if (strict && over)
      errors.push({ field: 'components', code: 'manufacturing.error.consumeStrict', params })
    else if (delta > 1e-9 && warning && over)
      errors.push({ field: 'components', code: 'manufacturing.error.consumeWarning', params })
    else if (delta > 1e-9) {
      if (bom?.consumption === 'warning' && over) confirmed = true
      increases.push({ entry, delta })
    }
  }
  if (errors.length) return { ok: false, errors }
  if (!increases.length) {
    const refused = await edited.apply()
    if (refused) return refused
    // A save that only drops or swaps lines leaves its trace on the order too (#2249).
    if (!backflush)
      await writeReport(ctx, row, null, recording.forSale, reporter.reportedBy, [], edited.changes)
    return { ok: true, id: row.id, pickingId: null, overused: [] }
  }

  // Stock free at the source and below it, plus what this order already holds there.
  const source = (await ours(ctx, 'stock.Location', { id: row.sourceLocationId }))[0]
  const under = new Set(
    (await ours(ctx, 'stock.Location'))
      .filter(
        (location) =>
          location.id === source?.id ||
          (source &&
            String(location.parentPath).startsWith(String(source.parentPath)) &&
            location.id !== source.id),
      )
      .map((location) => String(location.id)),
  )
  const lotUsable = new Map<string, boolean>()
  const usable = async (lotId: unknown): Promise<boolean> => {
    const key = String(lotId)
    if (!lotUsable.has(key)) lotUsable.set(key, lotAvailable((await ours(ctx, 'stock.Lot', { id: key }))[0]))
    return lotUsable.get(key)!
  }
  const lotTracked = new Set<string>()
  for (const { entry, delta } of increases) {
    // M11 (owner 10-11-2026): a product not tracked by lot is used below zero and its line flagged
    // short; a lot-tracked one is refused as before. Its stock counts only lots it may be taken from
    // (T-16): a quarantined, expired or archived lot is never reserved, so counting it let the record
    // through with nothing issued and the line read as used.
    if ((await trackingOf(entry.productId)) === 'none') continue
    lotTracked.add(entry.productId)
    let free = 0
    for (const quant of await ours(ctx, 'stock.Quant', { productId: entry.productId }))
      if (under.has(String(quant.locationId)) && quant.lotId && (await usable(quant.lotId)))
        free += Number(quant.quantity) - Number(quant.reservedQuantity)
    let held = 0
    if (entry.moveId)
      for (const line of await ours(ctx, 'stock.MoveLine', { moveId: entry.moveId }))
        if (!line.picked && line.lotId && (await usable(line.lotId))) held += Number(line.quantity)
    if (free + held + 1e-9 < delta)
      errors.push({
        field: 'components',
        code: 'manufacturing.error.consumeShort',
        params: { product: await nameOf(entry.productId), available: exact(Math.max(0, free + held)) },
      })
  }
  if (errors.length) return { ok: false, errors }
  const refused = await edited.apply()
  if (refused) return refused

  const recorded = (await ours(ctx, 'manufacturing.ProductionMove', { productionId: row.id })).filter(
    (link) => link.kind === 'consumed',
  )
  // One transfer per record, numbered after the ones before it.
  const pickingId = nextRecordOf(String(row.id), recorded, 'consume')
  // The order lets go of what it holds, so the record takes the oldest-expiring lots first and
  // the order holds again for what it still needs, after.
  const rawPicking = (await ours(ctx, 'stock.Picking', { id: row.rawPickingId }))[0]
  const rawOpen = rawPicking && !['done', 'cancel'].includes(String(rawPicking.state))
  if (rawOpen) await stockFunctions.unreservePicking!.handler(ctx, { id: row.rawPickingId })
  try {
    // Shrink the order's component demand by the part now recorded as used.
    await ctx.tx(async (tx) => {
      for (const { entry, delta } of increases)
        if (entry.moveId && Number(entry.remaining) > 0)
          await resizeMoveDemand(tx, entry.moveId, Math.max(0, Number(entry.remaining) - delta))
    })
  } catch (error) {
    if (error instanceof InventoryRefused) return error.result
    throw error
  }
  const typeId = `${company(ctx)}:manufacturing:components`
  await stockFunctions.createPicking!.handler(ctx, {
    id: pickingId,
    name: `${String(row.name)} · ${new Date().toISOString().slice(0, 10)}`,
    pickingTypeId: typeId,
    locationId: row.sourceLocationId,
    locationDestId: row.productionLocationId,
    moveType: 'one',
    scheduledDate: now(),
  })
  for (const [index, { entry, delta }] of increases.entries()) {
    const moveId = `${pickingId}:${entry.productId}`
    await stockFunctions.addMove!.handler(ctx, {
      id: moveId,
      name: `${String(row.name)} · use ${index + 1}`,
      pickingId,
      productId: entry.productId,
      productUomId: entry.uomId,
      productUomQty: exact(delta),
      origin: String(row.name),
    })
    await ctx.db.insertIfAbsent('manufacturing.ProductionMove', {
      id: `${String(row.id)}:move:consumed:${moveId}`,
      productionId: row.id,
      moveId,
      kind: 'consumed',
      sequence: recorded.length + index + 1,
      confirmedBy: confirmed ? (ctx.actor ?? 'system') : null,
    })
  }
  await stockFunctions.confirmPicking!.handler(ctx, { id: pickingId })
  await stockFunctions.assignPicking!.handler(ctx, { id: pickingId })
  // Another order gives back what it holds of a component taken below zero before a delivery does.
  const completed = await completeIssueBelowZero(ctx, pickingId, [typeId])
  if (completed?.ok === false) return completed
  // A lot-tracked component is used only as far as a lot was issued: if the issue took less (a lot
  // became unusable since the check above), the record is refused and keeps nothing.
  for (const { entry, delta } of increases) {
    if (!lotTracked.has(entry.productId)) continue
    const issued = (await ours(ctx, 'stock.MoveLine', { moveId: `${pickingId}:${entry.productId}` }))
      .filter((line) => line.picked && line.lotId)
      .reduce((sum, line) => sum + Number(line.quantity), 0)
    if (issued + 1e-9 < delta)
      return {
        ok: false,
        errors: [
          {
            field: 'components',
            code: 'manufacturing.error.consumeShort',
            params: { product: await nameOf(entry.productId), available: exact(Math.max(0, issued)) },
          },
        ],
      }
  }
  for (const taken of completed.taken)
    await ctx.db.update(
      'manufacturing.ProductionMove',
      { id: `${String(row.id)}:move:consumed:${taken.moveId}` },
      { short: taken.quantity },
    )
  const stillOpen = (await ours(ctx, 'stock.Picking', { id: row.rawPickingId }))[0]
  if (stillOpen && !['done', 'cancel'].includes(String(stillOpen.state)))
    await stockFunctions.assignPicking!.handler(ctx, { id: row.rawPickingId })
  if (row.state === 'confirmed')
    await ctx.db.compareAndSet(
      'manufacturing.Production',
      { id: row.id },
      { state: 'confirmed' },
      { state: 'in_progress', startedAt: row.startedAt ?? now(), version: Number(row.version) + 1 },
    )
  const after = await consumptionOf(ctx, String(row.id))
  // The record of use: who recorded and reported it, and each line it raised (pieces when counted).
  const counted = new Map(
    posted.flatMap((input) => {
      const pieces = countedPiecesOf(input)
      return pieces == null ? [] : [[String(input.productId), pieces] as const]
    }),
  )
  if (!backflush)
    await writeReport(
      ctx,
      row,
      pickingId,
      recording.forSale,
      reporter.reportedBy,
      increases.map(({ entry, delta }) => ({
        productId: entry.productId,
        uomId: String(entry.uomId),
        quantity: exact(delta),
        consumed: String(
          after.find((line) => line.productId === entry.productId)?.consumed ?? entry.consumed,
        ),
        pieces: counted.get(entry.productId) ?? null,
      })),
      edited.changes,
    )
  return {
    ok: true,
    id: row.id,
    pickingId,
    overused: after
      .filter((entry) => !entry.extra && Number(entry.consumed) > Number(entry.need) + 1e-9)
      .map((entry) => ({ productId: entry.productId, need: entry.need, consumed: entry.consumed })),
  }
}

export const recordOutputHandler = async (ctx: Ctx, args: InputRow) => {
  const row = (await ours(ctx, 'manufacturing.Production', { id: args.id }))[0]
  if (!row) return invalid(issue('id', 'manufacturing.error.missing'))
  if (args.version != null && Number(args.version) !== Number(row.version))
    return invalid(issue('version', 'manufacturing.error.version'))
  if (!['confirmed', 'in_progress'].includes(String(row.state)) || !row.outputPickingId)
    return invalid(issue('state', 'manufacturing.error.state'))
  const quantity = Number(args.quantity)
  if (!(quantity > 0) || !Number.isFinite(quantity))
    return invalid(issue('quantity', 'manufacturing.error.invalid'))
  const product = (await ctx.db.select('product.Product', { id: row.productId }))[0]
  const template = product && (await ctx.db.select('product.Template', { id: product.templateId }))[0]
  const tracking = String(template?.tracking ?? 'none')
  if (tracking === 'serial') return invalid(issue('quantity', 'manufacturing.error.invalid'))
  // A BOM that knows what a unit weighs has each batch weighed within its tolerance.
  const bom = (await ours(ctx, 'manufacturing.Bom', { id: row.bomId }))[0]
  let weight: number | null = null
  if (Number(bom?.unitWeight ?? 0) > 0) {
    weight = Number(clean(args.weight) || Number.NaN)
    const expected = quantity * Number(bom!.unitWeight)
    const tolerance = Number(bom!.weightTolerance ?? 0) / 100
    const min = exact(expected * (1 - tolerance))
    const max = exact(expected * (1 + tolerance))
    if (!Number.isFinite(weight) || weight < Number(min) - 1e-9 || weight > Number(max) + 1e-9)
      return {
        ok: false,
        errors: [{ field: 'weight', code: 'manufacturing.error.weightOutOfRange', params: { min, max } }],
      }
  }
  // A lot is checked against its product's template, or the BOM's pH range by default (#1947).
  const qualityTemplate = tracking === 'lot' ? await templateForProduct(ctx, row.productId) : undefined
  const checked =
    tracking === 'lot' && (qualityTemplate != null || (bom?.phMin != null && bom?.phMax != null))
  const links = await ours(ctx, 'manufacturing.ProductionMove', { productionId: row.id })
  const pickingId = nextRecordOf(String(row.id), links, 'output')
  let lotId: string | null = null
  let lotName: string | null = null
  if (tracking === 'lot') {
    const base = clean(args.lotName) || lotDay(new Date())
    const taken = new Set(
      (await ours(ctx, 'stock.Lot', { productId: row.productId })).map((lot) => String(lot.name)),
    )
    lotName = base
    for (let suffix = 2; taken.has(lotName); suffix++) lotName = `${base}-${String(suffix)}`
    lotId = `${pickingId}:lot`
    const created = (await stockFunctions.createLot!.handler(ctx, {
      id: lotId,
      productId: row.productId,
      name: lotName,
      ref: String(row.name),
      // A BOM with a pH range holds each new lot until its quality check passes.
      ...(checked ? { quarantined: true, reason: 'qualityPending' } : {}),
    })) as Row
    if (created?.ok === false) return created
  }
  // The planned output shrinks by what is now booked.
  const finished = links.find((link) => link.kind === 'finished')
  const planned = finished ? (await ours(ctx, 'stock.Move', { id: finished.moveId }))[0] : null
  if (planned && !['done', 'cancel'].includes(String(planned.state)))
    try {
      await ctx.tx((tx) =>
        resizeMoveDemand(tx, planned.id, Math.max(0, Number(planned.productUomQty) - quantity)),
      )
    } catch (error) {
      if (error instanceof InventoryRefused) return error.result
      throw error
    }
  await stockFunctions.createPicking!.handler(ctx, {
    id: pickingId,
    name: `${String(row.name)} · ${lotName ?? new Date().toISOString().slice(0, 10)}`,
    pickingTypeId: `${company(ctx)}:manufacturing:outputs`,
    locationId: row.productionLocationId,
    locationDestId: row.destinationLocationId,
    moveType: 'direct',
    scheduledDate: now(),
  })
  const moveId = `${pickingId}:${String(row.productId)}`
  await stockFunctions.addMove!.handler(ctx, {
    id: moveId,
    name: `${String(row.name)} · output`,
    pickingId,
    productId: row.productId,
    productUomId: row.productUomId,
    productUomQty: exact(quantity),
    origin: String(row.name),
  })
  // Each batch enters stock at the provisional cost of the moment it is recorded.
  await ctx.db.update('stock.Move', { id: moveId }, { priceUnit: await provisionalCost(ctx, row) })
  await ctx.db.insertIfAbsent('manufacturing.ProductionMove', {
    id: `${String(row.id)}:move:output:${moveId}`,
    productionId: row.id,
    moveId,
    kind: 'output',
    sequence: links.length + 1,
    weight: weight == null ? null : exact(weight),
  })
  if (checked && lotId)
    await ctx.db.insertIfAbsent('manufacturing.QualityCheck', {
      id: `${lotId}:quality`,
      productionId: row.id,
      lotId,
      moveId,
      state: 'pending',
      templateId: qualityTemplate?.id ?? null,
    })
  await stockFunctions.confirmPicking!.handler(ctx, { id: pickingId })
  const line = (await stockFunctions.saveMoveLine!.handler(ctx, {
    id: `${moveId}:line`,
    moveId,
    quantity: exact(quantity),
    lotId,
    picked: true,
  })) as Row
  if (line?.ok === false) return line
  const completed = (await stockFunctions.completePicking!.handler(ctx, {
    id: pickingId,
    createBackorder: false,
  })) as Row
  if (completed?.ok === false) return completed
  const produced = exact(Number(row.quantityProduced ?? 0) + quantity)
  await ctx.db.update(
    'manufacturing.Production',
    { id: row.id },
    {
      quantityProduced: produced,
      ...(row.state === 'confirmed' ? { state: 'in_progress', startedAt: row.startedAt ?? now() } : {}),
      version: Number(row.version) + 1,
    },
  )
  return { ok: true, id: row.id, pickingId, lotId, lotName }
}

export const returnComponentsHandler = async (ctx: Ctx, args: InputRow) => {
  const row = (await ours(ctx, 'manufacturing.Production', { id: args.id }))[0]
  if (!row) return invalid(issue('id', 'manufacturing.error.missing'))
  if (args.version != null && Number(args.version) !== Number(row.version))
    return invalid(issue('version', 'manufacturing.error.version'))
  if (!['confirmed', 'in_progress'].includes(String(row.state)))
    return invalid(issue('state', 'manufacturing.error.state'))
  const current = new Map((await consumptionOf(ctx, String(row.id))).map((entry) => [entry.productId, entry]))
  const scale = await scaleFor(ctx)
  const links = await ours(ctx, 'manufacturing.ProductionMove', { productionId: row.id })
  const errors: Array<{ field: string; code: string; params?: Row }> = []
  const lines: Array<{ productId: unknown; uomId: unknown; quantity: number; priceUnit: string }> = []
  for (const input of Array.isArray(args.components) ? (args.components as Row[]) : []) {
    const entry = current.get(String(input.productId))
    const quantity = Number(input.quantity)
    if (!entry || !Number.isFinite(quantity) || quantity <= 0) {
      errors.push(issue('components', 'manufacturing.error.invalid'))
      continue
    }
    if (quantity > Number(entry.consumed) + 1e-9) {
      errors.push({
        field: 'components',
        code: 'manufacturing.error.returnTooMuch',
        params: { held: entry.consumed },
      })
      continue
    }
    // What this order was charged per unit of the component, over everything it took.
    let value = 0n
    let taken = 0n
    for (const link of links)
      if (link.kind === 'consumed' || link.kind === 'component')
        for (const line of await ours(ctx, 'stock.MoveLine', { moveId: link.moveId })) {
          const move = (await ours(ctx, 'stock.Move', { id: line.moveId }))[0]
          if (move?.productId !== entry.productId || line.value == null) continue
          value += moneyMinor(line.value, scale)
          taken += units(line.quantity)
        }
    lines.push({
      productId: entry.productId,
      uomId: entry.uomId,
      quantity,
      priceUnit: minorText(taken > 0n ? share(value, UNIT, taken) : 0n, scale),
    })
  }
  if (errors.length) return { ok: false, errors }
  if (!lines.length) return invalid(issue('components', 'manufacturing.error.invalid'))
  return bookTransfer(ctx, row, 'return', row.productionLocationId, row.sourceLocationId, lines, {
    kind: 'returned',
  })
}

export const scrapProductionHandler = async (ctx: Ctx, args: InputRow) => {
  const row = (await ours(ctx, 'manufacturing.Production', { id: args.id }))[0]
  if (!row) return invalid(issue('id', 'manufacturing.error.missing'))
  if (args.version != null && Number(args.version) !== Number(row.version))
    return invalid(issue('version', 'manufacturing.error.version'))
  if (!['confirmed', 'in_progress'].includes(String(row.state)))
    return invalid(issue('state', 'manufacturing.error.state'))
  const reason = clean(args.reason)
  if (!reason) return invalid(issue('reason', 'manufacturing.error.reasonRequired'))
  const quantity = Number(args.quantity)
  if (!Number.isFinite(quantity) || quantity <= 0)
    return invalid(issue('quantity', 'manufacturing.error.invalid'))
  const component = (await consumptionOf(ctx, String(row.id))).find(
    (entry) => entry.productId === args.productId,
  )
  const finished = args.productId === row.productId
  if (!component && !finished) return invalid(issue('productId', 'manufacturing.error.scrapProduct'))
  const from = finished ? row.destinationLocationId : row.sourceLocationId
  const result = await bookTransfer(
    ctx,
    row,
    'scrap',
    from,
    await scrapLocationOf(ctx),
    [{ productId: args.productId, uomId: finished ? row.productUomId : component!.uomId, quantity }],
    { kind: 'scrapped', reason },
  )
  return result
}

export const cancelProductionHandler = async (ctx: Ctx, args: InputRow) => {
  const row = (await ours(ctx, 'manufacturing.Production', { id: args.id }))[0]
  if (!row) return invalid(issue('id', 'manufacturing.error.missing'))
  if (row.state === 'cancelled') return { ok: true, id: row.id, version: row.version }
  if (row.state === 'done') return invalid(issue('state', 'manufacturing.error.state'))
  // Once output is booked, the order has stock history to account for; it closes, not cancels.
  if (Number(row.quantityProduced ?? 0) > 0) return invalid(issue('state', 'manufacturing.error.state'))
  if (Number(row.version) !== Number(args.version))
    return invalid(issue('version', 'manufacturing.error.version'))
  if (row.rawPickingId) await stockFunctions.cancelPicking!.handler(ctx, { id: row.rawPickingId })
  if (row.outputPickingId) await stockFunctions.cancelPicking!.handler(ctx, { id: row.outputPickingId })
  for (const work of await ours(ctx, 'manufacturing.WorkOrder', { productionId: row.id }))
    if (work.state !== 'done')
      await ctx.db.update('manufacturing.WorkOrder', { id: work.id }, { state: 'cancelled' })
  const changed = await transition(
    ctx,
    'manufacturing.Production',
    row,
    Number(args.version),
    ['draft', 'confirmed', 'in_progress'],
    { state: 'cancelled', cancelReason: clean(args.reason) || null },
  )
  if (!changed) return invalid(issue('version', 'manufacturing.error.version'))
  return { ok: true, id: row.id, version: Number(args.version) + 1 }
}

export const completeProductionHandler = async (ctx: Ctx, args: InputRow) => {
  const row = (await ours(ctx, 'manufacturing.Production', { id: args.id }))[0]
  if (!row) return invalid(issue('id', 'manufacturing.error.missing'))
  if (row.state === 'done') return { ok: true, id: row.id, version: row.version }
  if (!['confirmed', 'in_progress', 'to_close'].includes(String(row.state)))
    return invalid(issue('state', 'manufacturing.error.state'))
  if (Number(row.version) !== Number(args.version))
    return invalid(issue('version', 'manufacturing.error.version'))
  const workOrders = await ours(ctx, 'manufacturing.WorkOrder', { productionId: row.id })
  if (args.rest != null) return closeRecorded(ctx, row, workOrders, String(args.rest))
  // Booking the whole plan at once would book recorded output twice.
  if (Number(row.quantityProduced ?? 0) > 0) return invalid(issue('rest', 'manufacturing.error.invalid'))
  if (workOrders.some((work) => work.state !== 'done'))
    return invalid(issue('workOrders', 'manufacturing.error.state'))
  const produced = Number(args.producedQuantity ?? row.productQty)
  if (!(produced > 0)) return invalid(issue('producedQuantity', 'manufacturing.error.invalid'))
  if (!row.rawPickingId || !row.outputPickingId) return invalid(issue('state', 'manufacturing.error.state'))
  const rawPicking = (await ours(ctx, 'stock.Picking', { id: row.rawPickingId }))[0]
  const outputPicking = (await ours(ctx, 'stock.Picking', { id: row.outputPickingId }))[0]
  if (!rawPicking || !outputPicking) return invalid(issue('state', 'manufacturing.error.state'))
  // Recorded use shrinks the component moves, and using all of them cancels the transfer.
  const rawOpen = !['done', 'cancel'].includes(String(rawPicking.state))
  if (rawOpen) await stockFunctions.assignPicking!.handler(ctx, { id: row.rawPickingId })
  const rawMoves = (await ours(ctx, 'stock.Move', { pickingId: row.rawPickingId })).filter(
    (move) => move.state !== 'cancel',
  )
  for (const move of rawMoves) {
    const allocated = (await ours(ctx, 'stock.MoveLine', { moveId: move.id })).reduce(
      (sum, line) => sum + Number(line.quantity),
      0,
    )
    if (allocated + 1e-9 < Number(move.productUomQty))
      return invalid(issue('components', 'manufacturing.error.stockShortage'))
  }
  const requested = new Map<string, InputRow[]>()
  if (Array.isArray(args.outputs))
    for (const output of args.outputs as InputRow[]) {
      const held = requested.get(String(output.moveId)) ?? []
      held.push(output)
      requested.set(String(output.moveId), held)
    }
  const outputMoves = await ours(ctx, 'stock.Move', { pickingId: row.outputPickingId })
  const factor = produced / Number(row.productQty)
  for (const move of outputMoves) {
    const product = (await ctx.db.select('product.Product', { id: move.productId }))[0]
    const template = product && (await ctx.db.select('product.Template', { id: product.templateId }))[0]
    const tracking = String(template?.tracking ?? 'none')
    const commands = requested.get(String(move.id)) ?? []
    if (tracking !== 'none' && (!commands.length || commands.some((command) => !command.lotId)))
      return invalid(issue('outputs', 'manufacturing.error.invalid'))
    for (const command of commands)
      if (command.lotId) {
        const lot = (await ours(ctx, 'stock.Lot', { id: command.lotId }))[0]
        if (!lot || lot.productId !== move.productId)
          return invalid(issue('outputs', 'manufacturing.error.invalid'))
      }
  }
  let claimedVersion = Number(row.version)
  if (row.state !== 'to_close') {
    const claimed = await transition(
      ctx,
      'manufacturing.Production',
      row,
      Number(args.version),
      ['confirmed', 'in_progress'],
      { state: 'to_close' },
    )
    if (!claimed) return invalid(issue('version', 'manufacturing.error.version'))
    claimedVersion += 1
  }
  if (rawOpen)
    await stockFunctions.completePicking!.handler(ctx, {
      id: row.rawPickingId,
      createBackorder: false,
    })
  if (outputPicking.state !== 'done') {
    for (const move of outputMoves) {
      const commands = requested.get(String(move.id)) ?? [
        { quantity: quantityText(Number(move.productUomQty) * factor), lotId: null },
      ]
      for (const [index, command] of commands.entries()) {
        const saved = (await stockFunctions.saveMoveLine!.handler(ctx, {
          id: `${String(move.id)}:output:${String(command.lotId ?? index + 1)}`,
          moveId: move.id,
          quantity: command.quantity,
          lotId: command.lotId ?? null,
          picked: true,
        })) as Row
        if (saved.ok === false) throw new Error('validated manufacturing output was rejected')
      }
    }
    const finished = (await ours(ctx, 'manufacturing.ProductionMove', { productionId: row.id })).find(
      (link) => link.kind === 'finished',
    )
    if (finished)
      await ctx.db.update(
        'stock.Move',
        { id: finished.moveId },
        { priceUnit: await provisionalCost(ctx, row) },
      )
    await stockFunctions.completePicking!.handler(ctx, {
      id: row.outputPickingId,
      createBackorder: false,
    })
  }
  const current = (await ours(ctx, 'manufacturing.Production', { id: row.id }))[0]!
  const changed = await transition(ctx, 'manufacturing.Production', current, claimedVersion, 'to_close', {
    state: 'done',
    quantityProduced: quantityText(produced),
    finishedAt: now(),
  })
  if (!changed) return invalid(issue('version', 'manufacturing.error.version'))
  return { ok: true, id: row.id, version: claimedVersion + 1 }
}

export const productionFunctions: Record<string, FnSpec> = {
  listProductions: defineFn({
    input: { state: 'text?', productId: 'id?' },
    output: { id: 'id', name: 'text', productId: 'id', productQty: 'decimal', state: 'text' },
    effects: ['read:manufacturing.Production'],
    agent: true,
    handler: listProductionsHandler,
  }),
  /**
   * Open orders in the order the floor works them: in progress, then confirmed, then drafts, each
   * by priority and scheduled start; then done and cancelled. Each open order says whether its
   * components are there (`ready`), covered by receipts on their way (`waiting`) or short.
   *
   * Confirmed orders take stock in queue order, so a later one sees what an earlier one left.
   * A draft reads what the confirmed orders left without taking it, so two drafts never compete.
   */
  productionQueue: defineFn({
    input: {},
    output: {
      id: 'id',
      name: 'text',
      productId: 'id',
      productQty: 'decimal',
      state: 'text',
      material: 'text?',
      shortages: 'json?',
      /** Something was used below zero on it (M11); its `material` then reads `short`. */
      shortUsed: 'bool?',
      orderSource: 'text?',
      productUomId: 'id?',
      quantityProduced: 'decimal?',
      scheduledStart: 'datetime?',
      deadline: 'datetime?',
      priority: 'int?',
      version: 'int?',
    },
    effects: [
      'read:manufacturing.Production',
      'read:manufacturing.ProductionMove',
      'read:manufacturing.Bom',
      'read:manufacturing.BomLine',
      'read:stock.Move',
      'read:stock.Quant',
      'read:stock.Location',
    ],
    agent: true,
    handler: productionQueueHandler,
  }),
  getProduction: defineFn({
    input: { id: 'id' },
    output: {
      id: 'id',
      name: 'text',
      priority: 'int?',
      cancelReason: 'text?',
      backorderOfId: 'id?',
      closedShort: 'bool?',
      orderSource: 'text?',
      saleOrderId: 'text?',
      saleLineId: 'text?',
      saleNotice: 'text?',
      orderpointId: 'text?',
      deadline: 'datetime?',
      origin: 'text?',
      bomId: 'id',
      productId: 'id',
      productQty: 'decimal',
      productUomId: 'id',
      quantityProduced: 'decimal',
      // Where it is made and when, so its page can save a draft as it is (M11).
      sourceLocationId: 'id?',
      productionLocationId: 'id?',
      destinationLocationId: 'id?',
      scheduledStart: 'datetime?',
      scheduledFinish: 'datetime?',
      state: 'text',
      version: 'int',
      moves: 'json?',
      workOrders: 'json?',
      /** A draft's materials (M11): typed for it when `planSaved`, otherwise what its BOM asks. */
      plan: 'json?',
      planSaved: 'bool?',
    },
    effects: [
      'read:manufacturing.Production',
      'read:manufacturing.ProductionMove',
      'read:manufacturing.WorkOrder',
      'read:stock.Move',
      'read:manufacturing.PlannedComponent',
      'read:manufacturing.Bom',
      'read:manufacturing.BomLine',
    ],
    agent: true,
    handler: getProductionHandler,
  }),
  saveProduction: defineFn({
    input: {
      id: 'id',
      name: 'text',
      /**
       * Left out, the product's version in use is taken; a product with none, or `null`, makes an
       * order without a BOM (M11), whose lines are added as it is made.
       */
      bomId: 'id?',
      productId: 'id?',
      priority: 'int?',
      productQty: 'decimal',
      productUomId: 'id',
      sourceLocationId: 'id',
      productionLocationId: 'id',
      destinationLocationId: 'id',
      scheduledStart: 'datetime',
      scheduledFinish: 'datetime?',
      origin: 'text?',
      version: 'int?',
      /**
       * What a draft is made of (M11), `[{ productId, quantity, uomId? }]`, each needed loss included;
       * it replaces what was typed before. Left out, what was typed stays, unless the product changes.
       */
      plan: 'json?',
    },
    output: { ok: 'bool', id: 'id?', version: 'int?', errors: 'json?' },
    effects: [
      ...PLAN_EFFECTS,
      'read:manufacturing.Bom',
      'read:manufacturing.Production',
      'write:manufacturing.Production',
      'read:stock.Location',
      'read:product.Product',
      'read:product.Template',
      'read:uom.Unit',
    ],
    idempotent: true,
    agent: true,
    handler: saveProductionHandler,
  }),
  confirmProduction: defineFn({
    /**
     * `plan` is what the order is made of, as `saveProduction` takes it; left out, what was typed for
     * the draft, else what its BOM asks. A product without a BOM in use keeps the materials as its BOM;
     * `updateBom` rewrites the BOM in use from them, for a reader who may edit BOMs (M11).
     */
    input: { id: 'id', version: 'int', plan: 'json?', updateBom: 'bool?' },
    output: { ok: 'bool', id: 'id?', version: 'int?', shortages: 'json?', errors: 'json?' },
    effects: confirmEffects,
    idempotent: true,
    agent: true,
    handler: confirmProductionHandler,
  }),
  startProduction: defineFn({
    input: { id: 'id', version: 'int' },
    output: { ok: 'bool', id: 'id?', version: 'int?', errors: 'json?' },
    effects: ['read:manufacturing.Production', 'write:manufacturing.Production'],
    idempotent: true,
    agent: true,
    handler: startProductionHandler,
  }),
  /**
   * What each component of an order needs and has used so far. `need` is the demand recorded at
   * confirmation; `consumed` adds up the recorded uses, each a done transfer of its own.
   */
  getConsumption: defineFn({
    input: { id: 'id' },
    output: { components: 'json', policy: 'text?', fixed: 'bool?', prefill: 'bool?' },
    effects: [
      'read:manufacturing.Production',
      // Whether the order's lines are fixed, and whether anything was recorded on it yet (M12).
      'read:manufacturing.Bom',
      'read:manufacturing.ConsumptionReport',
      'read:manufacturing.ProductionMove',
      'read:manufacturing.AddedComponent',
      'read:stock.Move',
      // A line picked on the component move reads as used.
      'read:stock.MoveLine',
    ],
    agent: true,
    handler: getConsumptionHandler,
  }),
  /**
   * Record what the floor has used, as totals per component. Only the increase moves: it leaves
   * the source for the production location in one done transfer, oldest-expiring lots first, and
   * the order's own component demand shrinks by as much. A total below what is already recorded
   * is refused (returning the excess is its own command), a BOM set to `strict` refuses using more
   * than it needs, and stock short of any increase refuses the whole record.
   *
   * Without a BOM or under a flexible one the BOM only starts the lines (M11, M12): a posted product
   * the order has no line for is added, needing nothing, and `removed` drops lines nothing was
   * recorded against (`componentUsed` otherwise). A swap is the old line removed and the new one
   * posted. Using an added line is never over the BOM. The order's own product is refused as a
   * component (`componentProduct`). Under a BOM that warns or blocks the same holds (Q22): an added
   * line is judged by neither policy, which judges only the lines the BOM gave. The BOM itself never
   * changes here.
   */
  consumeProduction: defineFn({
    /**
     * `confirmOveruse` lets a `warning` BOM record past its need; who confirmed is kept on the
     * record. Without it such a record is refused with `consumeWarning`.
     */
    input: {
      id: 'id',
      components: 'json',
      removed: 'json?',
      confirmOveruse: 'bool?',
      version: 'int?',
      /** Who on the floor reported the figures: required when sales records (M11). */
      reportedBy: 'text?',
    },
    output: { ok: 'bool', id: 'id?', pickingId: 'id?', overused: 'json?', errors: 'json?' },
    effects: [...new Set([...consumeEffects, ...RECORDING_EFFECTS, ...REPORT_EFFECTS])],
    idempotent: true,
    agent: true,
    handler: consumeProductionHandler,
  }),
  /**
   * Book finished goods as they are made: each record is one done receipt from the production
   * location and, for a product tracked by lot, one lot named after the day (`YYMMDD`, then `-2`,
   * `-3` when taken) unless named. The planned output shrinks by as much, so closing books only
   * what was not recorded.
   */
  recordOutput: defineFn({
    input: { id: 'id', quantity: 'decimal', lotName: 'text?', weight: 'text?', version: 'int?' },
    output: { ok: 'bool', id: 'id?', pickingId: 'id?', lotId: 'id?', lotName: 'text?', errors: 'json?' },
    effects: [
      ...outputEffects,
      ...costEffects,
      'write:stock.Move',
      'read:manufacturing.Bom',
      'write:manufacturing.QualityCheck',
      'read:manufacturing.QualityTemplate',
    ],
    idempotent: true,
    agent: true,
    handler: recordOutputHandler,
  }),
  /**
   * Give unused components back: each comes back from the production location to the order's
   * source at what it was taken for this order, and what the order used goes down. More than was
   * used, net of what came back, is refused with `returnTooMuch`.
   */
  returnComponents: defineFn({
    input: { id: 'id', components: 'json', version: 'int?' },
    output: { ok: 'bool', id: 'id?', pickingId: 'id?', errors: 'json?' },
    effects: [
      ...consumeEffects,
      ...outputEffects,
      'write:stock.Move',
      'read:stock.MoveLine',
      'read:company.Company',
    ],
    idempotent: true,
    agent: true,
    handler: returnComponentsHandler,
  }),
  /**
   * Scrap the order's product or one of its components, with the reason why: out of the order's
   * destination (product) or source (component) to the scrap location, valued at average cost.
   */
  scrapProduction: defineFn({
    input: { id: 'id', productId: 'id', quantity: 'text', reason: 'text?', version: 'int?' },
    output: { ok: 'bool', id: 'id?', pickingId: 'id?', errors: 'json?' },
    effects: [
      ...consumeEffects,
      ...outputEffects,
      ...effectsOf(stockFunctions.saveLocation),
      'write:stock.Move',
    ],
    idempotent: true,
    agent: true,
    handler: scrapProductionHandler,
  }),
  cancelProduction: defineFn({
    /** The backend asks for a reason; the channel API keeps cancelling without one. */
    input: { id: 'id', version: 'int', reason: 'text?' },
    output: { ok: 'bool', id: 'id?', version: 'int?', errors: 'json?' },
    effects: [
      'read:manufacturing.Production',
      'write:manufacturing.Production',
      'read:manufacturing.WorkOrder',
      'write:manufacturing.WorkOrder',
      ...effectsOf(stockFunctions.cancelPicking),
    ],
    idempotent: true,
    agent: true,
    handler: cancelProductionHandler,
  }),
  /**
   * Consume the components and book the outputs.
   *
   * There is no transaction around this, and there cannot be one: every stock
   * command it calls — `assignPicking` through `reserveMove`, `saveMoveLine`,
   * `completePicking` — opens a transaction of its own, and the adapter has no
   * re-entrancy guard, so an enclosing one deadlocks rather than protecting
   * anything. Do not add one without first making those commands compose.
   *
   * What stands in for it is `to_close` plus the picking states. The order is
   * moved to `to_close` before any stock is touched, and every step afterwards
   * asks whether it has already happened, so a completion interrupted between
   * consuming the components and booking the outputs finishes correctly when it
   * is called again. That is a real property and is tested; what it is not is
   * automatic, so an interrupted order sits in `to_close` with its components
   * gone until somebody completes it again.
   */
  completeProduction: defineFn({
    /**
     * With `rest`, an order whose output was recorded closes: components nobody recorded are taken
     * as the BOM asks for what was made (backflush), what was not made is either a new confirmed
     * order (`backorder`) or closed short (`close`). Without it, as before, one call books the whole
     * output and consumption at once.
     */
    input: { id: 'id', version: 'int', producedQuantity: 'decimal?', outputs: 'json?', rest: 'text?' },
    output: { ok: 'bool', id: 'id?', version: 'int?', backorderId: 'id?', errors: 'json?' },
    effects: [
      ...consumeEffects,
      ...confirmEffects,
      'read:stock.Location',
      'read:uom.Unit',
      ...effectsOf(stockFunctions.cancelPicking),
      ...costEffects,
      ...outputEffects,
      ...settleEffects,
      'write:stock.Move',
      'read:manufacturing.Production',
      'write:manufacturing.Production',
      'read:manufacturing.ProductionMove',
      'read:manufacturing.WorkOrder',
      'read:stock.Move',
      'read:stock.MoveLine',
      'read:stock.Lot',
      'read:product.Product',
      'read:product.Template',
      ...effectsOf(stockFunctions.assignPicking, stockFunctions.saveMoveLine, stockFunctions.completePicking),
    ],
    idempotent: true,
    agent: true,
    handler: completeProductionHandler,
  }),
}
