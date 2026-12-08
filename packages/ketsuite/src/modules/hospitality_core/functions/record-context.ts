import { asc, defineFn, desc, eq, from, inArray, isTimezone } from '@ketvietlab/ketjs'
import type { FnSpec } from '@ketvietlab/ketjs'
import { catalogueRecords } from '../records/config.ts'
import { hasPropertyScope, readRecord } from './command.ts'
import { rateChangesForRead } from './rate-change-details.ts'
import { amenityRoomTypes } from './amenity-access.ts'
import { policyHistory } from './policy-history.ts'
export const catalogueRecordFunctions: Record<string, FnSpec> = Object.fromEntries(
  catalogueRecords
    .filter((definition) => !['service', 'notice', 'cleaningTask'].includes(definition.kind))
    .map((definition) => [
      definition.read,
      defineFn({
        input: { id: 'id' },
        output: { record: 'json?' },
        effects: [
          `read:hospitality_core.${definition.model}`,
          'read:hospitality_core.Property',
          ...(definition.kind === 'policy'
            ? ['read:hospitality_core.PolicyChange', 'read:user.User', 'read:company.Company']
            : []),
          ...(['rate', 'room', 'roomType'].includes(definition.kind)
            ? ['read:hospitality_core.OperationalChange', 'read:user.User']
            : []),
          ...(definition.kind === 'amenity'
            ? ['read:hospitality_core.RoomType', 'read:hospitality_core.RoomTypeAmenity']
            : []),
          ...(definition.kind === 'roomType'
            ? [
                'read:hospitality_core.Bed',
                'read:hospitality_core.RoomTypeAmenity',
                'read:hospitality_core.Amenity',
              ]
            : []),
        ],
        handler: async (ctx, args) => {
          const record = await readRecord(ctx, `hospitality_core.${definition.model}`, args.id)
          if (record?.propertyId) {
            const property = await readRecord(ctx, 'hospitality_core.Property', record.propertyId)
            if (!property || !hasPropertyScope(ctx, property)) return { record: null }
            if (['rate', 'room', 'roomType'].includes(definition.kind)) record.timezone = property.timezone
          }
          if (record && ['rate', 'room', 'roomType'].includes(definition.kind)) {
            const H = ctx.table('hospitality_core.OperationalChange')
            const history = await ctx.db.all(
              from(H)
                .select(H.id, H.action, H.actorId!, H.occurredAt, H.details)
                .where(
                  eq(H.companyId!, ctx.scope.company),
                  eq(H.propertyId, record.propertyId),
                  eq(H.entityId, record.id),
                  inArray(
                    H.action,
                    definition.kind === 'rate'
                      ? ['saveRatePlan']
                      : definition.kind === 'room'
                        ? ['saveRoom', 'archiveRoom']
                        : ['saveRoomType', 'archiveRoomType'],
                  ),
                )
                .orderBy(desc(H.occurredAt), desc(H.id))
                .limit(20),
            )
            const names = new Map<unknown, unknown>()
            if (ctx.manifest.models['user.User']) {
              const U = ctx.table('user.User'),
                ids = [...new Set(history.map((row) => row.actorId).filter(Boolean))]
              if (ids.length)
                for (const user of await ctx.db.all(
                  from(U).select(U.id, U.name).where(inArray(U.id, ids)).limit(20),
                ))
                  names.set(user.id, user.name)
            }
            record.history = history.map((row) => {
              const details =
                row.details && typeof row.details === 'object' ? (row.details as Record<string, unknown>) : {}
              return {
                id: row.id,
                ...(definition.kind === 'rate'
                  ? {}
                  : {
                      action: row.action,
                      active: typeof details.active === 'boolean' ? details.active : null,
                    }),
                actorId: row.actorId,
                actorName: names.get(row.actorId) ?? null,
                occurredAt: row.occurredAt,
                created: details.created === true,
                changes: definition.kind === 'rate' ? rateChangesForRead(details.changes) : [],
              }
            })
          }
          if (record && definition.kind === 'policy') {
            const company = await readRecord(ctx, 'company.Company', ctx.scope.company)
            record.timezone = isTimezone(String(company?.accountingTimezone ?? ''))
              ? company!.accountingTimezone
              : 'UTC'
            record.history = await policyHistory(ctx, record.id)
          }
          if (record && definition.kind === 'roomType') {
            const B = ctx.table('hospitality_core.Bed'),
              L = ctx.table('hospitality_core.RoomTypeAmenity'),
              A = ctx.table('hospitality_core.Amenity')
            const beds = await ctx.db.all(
              from(B).where(eq(B.roomTypeId, record.id)).orderBy(asc(B.id)).limit(2),
            )
            const links = await ctx.db.all(
              from(L).select(L.amenityId).where(eq(L.roomTypeId, record.id)).limit(101),
            )
            if (links.length > 100) throw new Error('Room type exceeds the supported 100 amenity assignments')
            record.bedType = beds.length === 1 ? beds[0]!.type : 'keep'
            record.bedQuantity = beds.length === 1 ? beds[0]!.quantity : null
            record.amenityIds = links.map((link) => String(link.amenityId))
            record.amenityOptions = links.length
              ? await ctx.db.all(
                  from(A)
                    .select(A.id, A.name, A.active)
                    .where(inArray(A.id, record.amenityIds as string[])),
                )
              : []
          }
          if (record && definition.kind === 'amenity') {
            const scope = await amenityRoomTypes(ctx, record.id)
            record.roomTypeIds = scope.links.map((link) => String(link.roomTypeId))
            record.roomTypeOptions = scope.links.map((link) => {
              const type = scope.types.find((row) => row.id === link.roomTypeId)!
              const property = scope.properties.find((row) => row.id === type.propertyId)!
              return {
                id: type.id,
                propertyId: type.propertyId,
                name: `${String(property.name)} · ${String(type.name)}`,
                active: type.active,
              }
            })
          }
          return {
            record: record
              ? Object.fromEntries(
                  [
                    ...new Set([
                      'id',
                      'version',
                      'active',
                      'state',
                      'status',
                      'propertyId',
                      'code',
                      'name',
                      ...(definition.kind === 'roomType' ? ['amenityOptions'] : []),
                      ...(definition.kind === 'amenity' ? ['roomTypeOptions'] : []),
                      ...(['rate', 'room', 'roomType', 'policy'].includes(definition.kind)
                        ? ['history', 'timezone']
                        : []),
                      ...definition.fields.map((field) => field.name),
                    ]),
                  ].map((key) => [key, record[key] ?? null]),
                )
              : null,
          }
        },
      }),
    ]),
)
