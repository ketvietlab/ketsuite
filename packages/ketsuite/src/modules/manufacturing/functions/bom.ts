import { and, defineFn, deleteFrom, eq, from, inArray } from '@ketvietlab/ketjs'
import type { Ctx, FnSpec, Row } from '@ketvietlab/ketjs'
import { quantityText } from '../../stock/quantity-text.ts'
import { BOM_TYPES } from '../types.ts'

import {
  type InputRow,
  now,
  clean,
  issue,
  invalid,
  CONSUMPTION,
  bomState,
  company,
  ours,
  productUnit,
  bomDetail,
  validateBomParts,
  saveBomEffects,
  productionsHolding,
} from './shared.ts'

/** The company's bills of materials, of one product, of several (one read for a page of variants) or all. */
const bomRows = async (ctx: Ctx, args: InputRow): Promise<Row[]> => {
  if (Array.isArray(args.productIds)) {
    const ids = [...new Set(args.productIds.map(String))]
    if (!ids.length) return []
    const B = ctx.table('manufacturing.Bom')
    return ctx.db.all(from(B).where(and(inArray(B.productId, ids), eq(B.companyId, company(ctx)))))
  }
  return ours(ctx, 'manufacturing.Bom', args.productId ? { productId: args.productId } : {})
}

export const listBomsHandler = async (ctx: Ctx, args: InputRow) => {
  const rows = await bomRows(ctx, args)
  // Only the version in use holds the code; the others read it through their family.
  const familyCode = new Map<string, string>()
  for (const row of rows) if (row.code) familyCode.set(String(row.familyId ?? row.id), String(row.code))
  return rows
    .filter((row) => args.includeArchived === true || bomState(row) !== 'archived')
    .map(
      (row): Row => ({
        ...row,
        state: bomState(row),
        version: Number(row.version ?? 1),
        familyCode: familyCode.get(String(row.familyId ?? row.id)) ?? row.code ?? null,
      }),
    )
    .sort(
      (a, b) =>
        String(a.familyCode ?? a.id).localeCompare(String(b.familyCode ?? b.id)) ||
        Number(b.version) - Number(a.version),
    )
}

export const getBomHandler = async (ctx: Ctx, args: InputRow) => {
  const row = (await ours(ctx, 'manufacturing.Bom', { id: args.id }))[0]
  if (!row) return null
  const familyId = String(row.familyId ?? row.id)
  const family = row.familyId
    ? [
        ...(await ours(ctx, 'manufacturing.Bom', { familyId })),
        ...(await ours(ctx, 'manufacturing.Bom', { id: familyId })),
      ].filter((other, index, all) => all.findIndex((seen) => seen.id === other.id) === index)
    : [row]
  return {
    ...(await bomDetail(ctx, row)),
    state: bomState(row),
    version: Number(row.version ?? 1),
    familyCode: family.find((other) => other.code)?.code ?? null,
    versions: family
      .map((other) => ({
        id: other.id,
        version: Number(other.version ?? 1),
        state: bomState(other),
        requestedBy: other.requestedBy ?? null,
        approvedBy: other.approvedBy ?? null,
        approvedAt: other.approvedAt ?? null,
        reason: other.reason ?? null,
      }))
      .sort((a, b) => b.version - a.version),
  }
}

export const saveBomHandler = async (ctx: Ctx, args: InputRow) => {
  const id = String(args.id)
  const type = String(args.type ?? 'normal')
  const converted = await productUnit(ctx, args.productId, args.productUomId, args.productQty)
  const lines = Array.isArray(args.lines) ? (args.lines as InputRow[]).map((row) => ({ ...row })) : []
  const operations = Array.isArray(args.operations)
    ? (args.operations as InputRow[]).map((row) => ({ ...row }))
    : []
  const byproducts = Array.isArray(args.byproducts)
    ? (args.byproducts as InputRow[]).map((row) => ({ ...row }))
    : []
  const errors = await validateBomParts(ctx, id, lines, operations, byproducts)
  if (!converted) errors.push(issue('productQty', 'manufacturing.error.invalid'))
  if (!BOM_TYPES.includes(type as never)) errors.push(issue('type', 'manufacturing.error.invalid'))
  const existing = (await ours(ctx, 'manufacturing.Bom', { id }))[0]
  // Only a draft version changes; one in review, in use or archived is a record.
  if (existing?.state && existing.state !== 'draft')
    return { ok: false, errors: [issue('state', 'manufacturing.error.state')] }
  // A later version takes the family's code when it is approved, not before.
  const code =
    existing?.familyId && existing.familyId !== existing.id
      ? (existing.code ?? null)
      : clean(args.code) || null
  if (code && (await ours(ctx, 'manufacturing.Bom', { code })).some((row) => String(row.id) !== id))
    errors.push(issue('code', 'manufacturing.error.invalid'))
  const consumption =
    args.consumption == null ? (existing?.consumption ?? null) : clean(args.consumption) || null
  if (consumption && !CONSUMPTION.includes(consumption as never))
    errors.push(issue('consumption', 'manufacturing.error.invalid'))
  const decimalOr = (value: unknown, kept: unknown) =>
    value == null ? (kept ?? null) : clean(value) === '' ? null : Number(value)
  const unitWeight = decimalOr(args.unitWeight, existing?.unitWeight)
  const weightTolerance = decimalOr(args.weightTolerance, existing?.weightTolerance)
  if (unitWeight != null && !(Number(unitWeight) > 0))
    errors.push(issue('unitWeight', 'manufacturing.error.invalid'))
  if (weightTolerance != null && !(Number(weightTolerance) >= 0 && Number(weightTolerance) <= 50))
    errors.push(issue('weightTolerance', 'manufacturing.error.invalid'))
  // A pH range has both ends on the 0–14 scale, the lower first.
  const phMin = decimalOr(args.phMin, existing?.phMin)
  const phMax = decimalOr(args.phMax, existing?.phMax)
  const onScale = (value: unknown) => Number(value) >= 0 && Number(value) <= 14
  if (phMin != null && !onScale(phMin)) errors.push(issue('phMin', 'manufacturing.error.invalid'))
  if (phMax != null && !onScale(phMax)) errors.push(issue('phMax', 'manufacturing.error.invalid'))
  if ((phMin == null) !== (phMax == null))
    errors.push(issue(phMin == null ? 'phMin' : 'phMax', 'manufacturing.error.phRange'))
  else if (phMin != null && onScale(phMin) && onScale(phMax) && Number(phMin) > Number(phMax))
    errors.push(issue('phMax', 'manufacturing.error.phRange'))
  if (errors.length) return { ok: false, errors }

  if (existing && (await productionsHolding(ctx, id)).length)
    return { ok: false, errors: [issue('id', 'manufacturing.error.bomInUse')] }
  const versioned = existing ? Boolean(existing.state) : args.draft === true
  await ctx.tx(async (tx) => {
    const values = {
      code,
      productId: args.productId,
      productQty: quantityText(converted!.quantity),
      productUomId: converted!.uomId,
      type,
      consumption,
      unitWeight: unitWeight == null ? null : String(unitWeight),
      weightTolerance: weightTolerance == null ? null : String(weightTolerance),
      phMin: phMin == null ? null : String(phMin),
      phMax: phMax == null ? null : String(phMax),
      toOrder: args.toOrder == null ? (existing?.toOrder ?? null) : args.toOrder === true,
      active: versioned ? false : (args.active ?? true),
    }
    if (existing) await tx.db.update('manufacturing.Bom', { id }, values)
    else
      await tx.db.insert('manufacturing.Bom', {
        id,
        ...values,
        ...(versioned ? { version: 1, state: 'draft', familyId: id } : {}),
      })

    const L = tx.table('manufacturing.BomLine')
    const B = tx.table('manufacturing.Byproduct')
    const O = tx.table('manufacturing.Operation')
    await tx.db.del(deleteFrom(L).where(eq(L.bomId, id)))
    await tx.db.del(deleteFrom(B).where(eq(B.bomId, id)))
    await tx.db.del(deleteFrom(O).where(eq(O.bomId, id)))

    for (const [index, operation] of operations.entries())
      await tx.db.insert('manufacturing.Operation', {
        id: operation.id,
        bomId: id,
        workCenterId: operation.workCenterId,
        name: clean(operation.name),
        sequence: Number(operation.sequence ?? (index + 1) * 10),
        durationExpected: Math.max(0, Number(operation.durationExpected ?? 0)),
        timeMode: operation.timeMode ?? null,
        instructions: clean(operation.instructions) || null,
      })
    for (const [index, line] of lines.entries()) {
      const unit = await productUnit(tx, line.productId, line.productUomId, line.productQty)
      await tx.db.insert('manufacturing.BomLine', {
        id: clean(line.id) || `${id}:line:${index + 1}`,
        bomId: id,
        productId: line.productId,
        productQty: quantityText(unit!.quantity),
        productUomId: unit!.uomId,
        operationId: line.operationId ?? null,
        lossPercent:
          line.lossPercent == null || line.lossPercent === '' ? null : String(Number(line.lossPercent)),
        sequence: Number(line.sequence ?? (index + 1) * 10),
      })
    }
    for (const [index, byproduct] of byproducts.entries()) {
      const unit = await productUnit(tx, byproduct.productId, byproduct.productUomId, byproduct.productQty)
      await tx.db.insert('manufacturing.Byproduct', {
        id: clean(byproduct.id) || `${id}:byproduct:${index + 1}`,
        bomId: id,
        productId: byproduct.productId,
        productQty: quantityText(unit!.quantity),
        productUomId: unit!.uomId,
        sequence: Number(byproduct.sequence ?? (index + 1) * 10),
      })
    }
  })
  return { ok: true, id }
}

export const submitBomHandler = async (ctx: Ctx, args: InputRow) => {
  const row = (await ours(ctx, 'manufacturing.Bom', { id: args.id }))[0]
  if (!row) return invalid(issue('id', 'manufacturing.error.missing'))
  if (row.state === 'review') return { ok: true, id: row.id }
  if (row.state !== 'draft') return invalid(issue('state', 'manufacturing.error.state'))
  if (!(await ours(ctx, 'manufacturing.BomLine', { bomId: row.id })).length)
    return invalid(issue('lines', 'manufacturing.error.bomEmpty'))
  const reason = clean(args.reason)
  if (!reason) return invalid(issue('reason', 'manufacturing.error.required'))
  await ctx.db.update(
    'manufacturing.Bom',
    { id: row.id },
    {
      state: 'review',
      reason,
      requestedBy: ctx.actor ?? null,
      requestedAt: now(),
      approvedBy: null,
      approvedAt: null,
    },
  )
  return { ok: true, id: String(row.id) }
}

export const approveBomHandler = async (ctx: Ctx, args: InputRow) => {
  const row = (await ours(ctx, 'manufacturing.Bom', { id: args.id }))[0]
  if (!row) return invalid(issue('id', 'manufacturing.error.missing'))
  if (row.state === 'active') return { ok: true, id: row.id }
  if (row.state !== 'review') return invalid(issue('state', 'manufacturing.error.state'))
  if (!ctx.actor || row.requestedBy === ctx.actor)
    return invalid(issue('approvedBy', 'manufacturing.error.sameReviewer'))
  const familyId = String(row.familyId ?? row.id)
  const family = await ours(ctx, 'manufacturing.Bom', { familyId })
  const current = [...family, ...(await ours(ctx, 'manufacturing.Bom', { id: familyId }))].filter(
    (other) => other.id !== row.id && bomState(other) === 'active',
  )
  const code = row.code ?? current.find((other) => other.code)?.code ?? null
  await ctx.tx(async (tx) => {
    for (const other of current)
      await tx.db.update(
        'manufacturing.Bom',
        { id: other.id },
        { state: 'archived', active: false, code: null },
      )
    await tx.db.update(
      'manufacturing.Bom',
      { id: row.id },
      { state: 'active', active: true, code, approvedBy: ctx.actor, approvedAt: now() },
    )
  })
  return { ok: true, id: String(row.id) }
}

export const rejectBomHandler = async (ctx: Ctx, args: InputRow) => {
  const row = (await ours(ctx, 'manufacturing.Bom', { id: args.id }))[0]
  if (!row) return invalid(issue('id', 'manufacturing.error.missing'))
  if (row.state === 'draft') return { ok: true, id: row.id }
  if (row.state !== 'review') return invalid(issue('state', 'manufacturing.error.state'))
  const reason = clean(args.reason)
  if (!reason) return invalid(issue('reason', 'manufacturing.error.required'))
  await ctx.db.update('manufacturing.Bom', { id: row.id }, { state: 'draft', reason })
  return { ok: true, id: String(row.id) }
}

export const newBomVersionHandler = async (ctx: Ctx, args: InputRow) => {
  const source = (await ours(ctx, 'manufacturing.Bom', { id: args.id }))[0]
  if (!source) return invalid(issue('id', 'manufacturing.error.missing'))
  const familyId = String(source.familyId ?? source.id)
  const family = [
    ...(await ours(ctx, 'manufacturing.Bom', { familyId })),
    ...(source.familyId ? [] : [source]),
  ]
  const open = family.find((row) => row.state === 'draft' || row.state === 'review')
  if (open) return { ok: true, id: String(open.id), version: Number(open.version ?? 1) }
  const version = Math.max(...family.map((row) => Number(row.version ?? 1))) + 1
  const id = String(args.newId)
  const detail = await bomDetail(ctx, source)
  await ctx.tx(async (tx) => {
    // A BOM from before versions joins the family it starts.
    if (!source.familyId)
      await tx.db.update(
        'manufacturing.Bom',
        { id: source.id },
        { familyId, version: Number(source.version ?? 1), state: bomState(source) },
      )
    await tx.db.insert('manufacturing.Bom', {
      id,
      code: null,
      productId: source.productId,
      productQty: source.productQty,
      productUomId: source.productUomId,
      type: source.type,
      active: false,
      consumption: source.consumption ?? null,
      unitWeight: source.unitWeight ?? null,
      weightTolerance: source.weightTolerance ?? null,
      phMin: source.phMin ?? null,
      phMax: source.phMax ?? null,
      toOrder: source.toOrder ?? null,
      version,
      state: 'draft',
      familyId,
      reason: null,
    })
    const operationIds = new Map<string, string>()
    for (const { companyId: _company, ...operation } of detail.operations as Row[]) {
      const operationId = `${id}:operation:${String(operation.sequence)}`
      operationIds.set(String(operation.id), operationId)
      await tx.db.insert('manufacturing.Operation', { ...operation, id: operationId, bomId: id })
    }
    for (const { companyId: _company, ...line } of detail.lines as Row[])
      await tx.db.insert('manufacturing.BomLine', {
        ...line,
        id: `${id}:line:${String(line.sequence)}`,
        bomId: id,
        operationId: line.operationId ? (operationIds.get(String(line.operationId)) ?? null) : null,
      })
    for (const { companyId: _company, ...byproduct } of detail.byproducts as Row[])
      await tx.db.insert('manufacturing.Byproduct', {
        ...byproduct,
        id: `${id}:byproduct:${String(byproduct.sequence)}`,
        bomId: id,
      })
  })
  return { ok: true, id, version }
}

export const archiveBomHandler = async (ctx: Ctx, args: InputRow) => {
  const row = (await ours(ctx, 'manufacturing.Bom', { id: args.id }))[0]
  if (!row) return invalid(issue('id', 'manufacturing.error.missing'))
  if (bomState(row) === 'archived') return { ok: true, id: row.id }
  if (row.state === 'review') return invalid(issue('state', 'manufacturing.error.state'))
  await ctx.db.update(
    'manufacturing.Bom',
    { id: row.id },
    { state: row.state ? 'archived' : null, active: false },
  )
  return { ok: true, id: String(row.id) }
}

export const bomFunctions: Record<string, FnSpec> = {
  listBoms: defineFn({
    input: { productId: 'id?', productIds: 'json?', includeArchived: 'bool?' },
    output: {
      id: 'id',
      code: 'text?',
      productId: 'id',
      productQty: 'decimal',
      type: 'text',
      state: 'text',
      version: 'int',
      familyId: 'id?',
      familyCode: 'text?',
      consumption: 'text?',
      // Whether a confirmed sale drafts an order from it (the product page reads it per variant).
      toOrder: 'bool?',
    },
    effects: ['read:manufacturing.Bom'],
    agent: true,
    handler: listBomsHandler,
  }),
  getBom: defineFn({
    input: { id: 'id' },
    output: {
      id: 'id',
      code: 'text?',
      productId: 'id',
      productQty: 'decimal',
      productUomId: 'id',
      type: 'text',
      familyId: 'id?',
      byproducts: 'json?',
      lines: 'json?',
      operations: 'json?',
      state: 'text',
      version: 'int',
      familyCode: 'text?',
      consumption: 'text?',
      unitWeight: 'decimal?',
      weightTolerance: 'decimal?',
      phMin: 'decimal?',
      phMax: 'decimal?',
      toOrder: 'bool?',
      reason: 'text?',
      versions: 'json?',
    },
    effects: [
      'read:manufacturing.Bom',
      'read:manufacturing.BomLine',
      'read:manufacturing.Operation',
      'read:manufacturing.Byproduct',
    ],
    agent: true,
    handler: getBomHandler,
  }),
  saveBom: defineFn({
    input: {
      id: 'id',
      code: 'text?',
      productId: 'id',
      productQty: 'decimal',
      productUomId: 'id',
      type: 'text?',
      active: 'bool?',
      consumption: 'text?',
      unitWeight: 'text?',
      weightTolerance: 'text?',
      phMin: 'text?',
      phMax: 'text?',
      toOrder: 'bool?',
      /** A new BOM saved as a draft version, to be submitted and approved before use. */
      draft: 'bool?',
      lines: 'json?',
      operations: 'json?',
      byproducts: 'json?',
    },
    output: { ok: 'bool', id: 'id?', errors: 'json?' },
    effects: saveBomEffects,
    idempotent: true,
    agent: true,
    handler: saveBomHandler,
  }),
  /** A draft version goes to review, with the reason it changes; it needs a line to make anything. */
  submitBom: defineFn({
    input: { id: 'id', reason: 'text' },
    output: { ok: 'bool', id: 'id?', errors: 'json?' },
    effects: ['read:manufacturing.Bom', 'write:manufacturing.Bom', 'read:manufacturing.BomLine'],
    idempotent: true,
    agent: true,
    handler: submitBomHandler,
  }),
  /**
   * Someone other than who submitted it puts a version in use. The version it replaces is
   * archived and hands over the family's code; orders already confirmed on it keep their numbers.
   */
  approveBom: defineFn({
    input: { id: 'id' },
    output: { ok: 'bool', id: 'id?', errors: 'json?' },
    effects: ['read:manufacturing.Bom', 'write:manufacturing.Bom'],
    idempotent: true,
    agent: true,
    handler: approveBomHandler,
  }),
  /** A version in review goes back to draft, with why. */
  rejectBom: defineFn({
    input: { id: 'id', reason: 'text' },
    output: { ok: 'bool', id: 'id?', errors: 'json?' },
    effects: ['read:manufacturing.Bom', 'write:manufacturing.Bom'],
    idempotent: true,
    agent: true,
    handler: rejectBomHandler,
  }),
  /**
   * The next draft version of a family, copied from the given one; asking again while a
   * draft is open answers that draft.
   */
  newBomVersion: defineFn({
    input: { id: 'id', newId: 'id' },
    output: { ok: 'bool', id: 'id?', version: 'int?', errors: 'json?' },
    effects: saveBomEffects,
    idempotent: true,
    agent: true,
    handler: newBomVersionHandler,
  }),
  /** Any version but one in review can be archived; orders made from it are untouched. */
  archiveBom: defineFn({
    input: { id: 'id' },
    output: { ok: 'bool', id: 'id?', errors: 'json?' },
    effects: ['read:manufacturing.Bom', 'write:manufacturing.Bom'],
    idempotent: true,
    agent: true,
    handler: archiveBomHandler,
  }),
}
