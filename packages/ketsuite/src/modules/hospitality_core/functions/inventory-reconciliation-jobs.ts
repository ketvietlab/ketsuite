import { createHash } from 'node:crypto'
import { asc, desc, defineFn, defineJob, eq, from, gt } from '@ketvietlab/ketjs'
import type { Ctx, JobSpec } from '@ketvietlab/ketjs'
import { addCalendarDays, dateKeyIn } from '../calendar.ts'
import { readInventoryWorkbench, inventoryWorkbenchReads } from './inventory-workbench.ts'
import { hasPropertyScope, readRecord, recordChange, reject, runCommand } from './command.ts'

const effects = [
  ...inventoryWorkbenchReads,
  'read:hospitality_core.CommandReceipt',
  'write:hospitality_core.CommandReceipt',
  'write:hospitality_core.OperationalChange',
]

export async function recordInventoryReconciliation(ctx: Ctx, args: Record<string, unknown>) {
  return runCommand(ctx, args, 'reconcileInventory', async (tx) => {
    const { record } = await readInventoryWorkbench(tx, args, args.includeInactive !== false)
    if (!record) reject('propertyId', 'property_scope')
    if (record.reconciliation.retry) reject('propertyId', 'transition_conflict')
    const report = {
      ...record.reconciliation,
      includeInactive: args.includeInactive !== false,
      from: record.from,
      to: record.to,
      page: record.page,
      pages: record.pages,
      drifts: record.roomTypes.flatMap((type) =>
        type.nights
          .filter((night) => night.reconciliation === 'drift')
          .map((night) => ({
            roomTypeId: type.id,
            date: night.date,
            sold: night.sold,
            expectedSold: night.expectedSold,
            drift: night.drift,
            totalManual: night.totalManual,
          })),
      ),
    }
    await recordChange(tx, record.property.id, record.property.id, 'inventory-reconciliation', report)
    return { ok: true, report }
  })
}

export const inventoryReconciliationFunctions = {
  reconcileInventory: defineFn({
    input: { propertyId: 'id', from: 'date?', page: 'int?', includeInactive: 'bool?', requestKey: 'text' },
    output: { ok: 'bool', errors: 'json?', report: 'json?' },
    effects,
    handler: recordInventoryReconciliation,
  }),
  getInventoryReconciliations: defineFn({
    input: { propertyId: 'id' },
    output: { rows: 'json' },
    effects: ['read:hospitality_core.Property', 'read:hospitality_core.OperationalChange'],
    handler: async (ctx, args) => {
      const property = await readRecord(ctx, 'hospitality_core.Property', args.propertyId)
      if (!property || !hasPropertyScope(ctx, property)) return { rows: [] }
      const T = ctx.table('hospitality_core.OperationalChange')
      return {
        rows: await ctx.db.all(
          from(T)
            .select(T.id, T.details, T.occurredAt)
            .where(
              eq(T.companyId!, ctx.scope.company),
              eq(T.propertyId, args.propertyId),
              eq(T.action, 'inventory-reconciliation'),
            )
            .orderBy(desc(T.occurredAt), desc(T.id))
            .limit(20),
        ),
      }
    },
  }),
}

/** Fan-out stays bounded. Continuations cover every property, type page and future night. */
export const inventoryReconciliationJobs: Record<string, JobSpec> = {
  scanInventoryReconciliation: defineJob({
    queue: 'maintenance',
    schedule: { every: '1h' },
    crossCompany: true,
    input: { after: 'id?', cycleId: 'text?' },
    effects: [
      'read:hospitality_core.Property',
      'enqueue:hospitality_core.reconcileInventoryWindow',
      'enqueue:hospitality_core.scanInventoryReconciliation',
    ],
    idempotent: true,
    handler: async (ctx, args) => {
      const cycleId = String(args.cycleId ?? ctx.job.id)
      const P = ctx.table('hospitality_core.Property')
      let query = from(P).select(P.id, P.companyId!, P.timezone).orderBy(asc(P.id)).limit(50)
      if (args.after) query = query.where(gt(P.id, args.after))
      const properties = await ctx.db.all(query)
      for (const property of properties) {
        const start = dateKeyIn(new Date(), String(property.timezone))
        await ctx.jobs.enqueue(
          'hospitality_core.reconcileInventoryWindow',
          { propertyId: property.id, from: start, until: addCalendarDays(start, 364), page: 1, cycleId },
          { company: String(property.companyId), uniqueKey: `inventory-reconcile:${cycleId}:${property.id}` },
        )
      }
      if (properties.length === 50)
        await ctx.jobs.enqueue(
          'hospitality_core.scanInventoryReconciliation',
          { after: properties.at(-1)!.id, cycleId },
          { uniqueKey: `inventory-reconcile-scan:${cycleId}:${properties.at(-1)!.id}` },
        )
    },
  }),
  reconcileInventoryWindow: defineJob({
    queue: 'maintenance',
    input: { propertyId: 'id', from: 'date', until: 'date', page: 'int', cycleId: 'text' },
    effects: [...effects, 'enqueue:hospitality_core.reconcileInventoryWindow'],
    idempotent: true,
    maxAttempts: 5,
    handler: async (ctx, args) => {
      const result = await recordInventoryReconciliation(ctx, {
        propertyId: args.propertyId,
        from: args.from,
        page: args.page,
        requestKey: createHash('sha256')
          .update(JSON.stringify([args.cycleId, args.propertyId, args.from, args.page]))
          .digest('hex'),
      })
      if (!result.ok) throw new Error('Inventory reconciliation snapshot unavailable; retry required')
      const report = result.report as { from: string; to: string; page: number; pages: number }
      const moreTypes = report.page < report.pages
      if (!moreTypes && report.to >= String(args.until)) return
      const next = moreTypes
        ? report.from
        : [addCalendarDays(report.from, 7), addCalendarDays(String(args.until), -6)].sort()[0]!
      if (!moreTypes && next <= report.from) return
      const page = moreTypes ? report.page + 1 : 1
      await ctx.jobs.enqueue(
        'hospitality_core.reconcileInventoryWindow',
        { ...args, from: next, page },
        { uniqueKey: `inventory-reconcile:${args.cycleId}:${args.propertyId}:${next}:${page}` },
      )
    },
  }),
}
