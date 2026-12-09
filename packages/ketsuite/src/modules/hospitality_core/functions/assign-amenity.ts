import { defineFn, eq, from } from '@ketvietlab/ketjs'
import type { FnSpec } from '@ketvietlab/ketjs'
import { appendContentChange } from '../content.ts'
import { amenityTarget, lockAmenity } from './amenity-access.ts'
import { catalogueCommand, failure, issue, record, result, success } from './catalogue-shared.ts'
import { claimVersion } from './command.ts'

export const assignAmenityHandler: FnSpec['handler'] = async (ctx, args) => {
  const target = await amenityTarget(ctx, String(args.target), args.targetId)
  const amenity = await record(ctx, 'hospitality_core.Amenity', args.amenityId)
  if (!amenity) return failure(issue('amenityId', 'amenity_missing'))
  if (amenity.scope !== (target.propertyTarget ? 'property' : 'room'))
    return failure(issue('amenityId', 'amenity_scope_mismatch'))
  const model = target.propertyTarget
    ? 'hospitality_core.PropertyAmenity'
    : 'hospitality_core.RoomTypeAmenity'
  const targetField = target.propertyTarget ? 'propertyId' : 'roomTypeId'
  const table = ctx.table(model)
  const existing = await ctx.db.one(
    from(table).where(
      eq(table.companyId!, ctx.scope.company),
      eq(table[targetField]!, args.targetId),
      eq(table.amenityId, args.amenityId),
    ),
  )
  if (existing) return success(existing.id)
  if (amenity.active !== true || target.row.active !== true || target.property.active !== true)
    return failure(issue('amenityId', 'amenity_assignments'))
  await claimVersion(ctx, 'hospitality_core.Property', target.property, args.expectedPropertyVersion)
  if (!target.propertyTarget)
    await claimVersion(ctx, 'hospitality_core.RoomType', target.row, args.expectedTargetVersion)
  await lockAmenity(ctx, amenity, true)
  await ctx.db.insert(model, { id: args.id, [targetField]: args.targetId, amenityId: args.amenityId })
  await appendContentChange(ctx, {
    propertyId: target.property.id,
    resourceType: target.propertyTarget ? 'property' : 'room_type',
    resourceId: args.targetId,
  })
  return success(args.id)
}

export const assignAmenityFunction = defineFn({
  input: {
    requestKey: 'text?',
    expectedVersion: 'int?',
    expectedTargetVersion: 'int?',
    expectedPropertyVersion: 'int?',
    id: 'id',
    target: 'text',
    targetId: 'id',
    amenityId: 'id',
  },
  output: result,
  effects: [
    'read:hospitality_core.CommandReceipt',
    'write:hospitality_core.CommandReceipt',
    'read:hospitality_core.Amenity',
    'write:hospitality_core.Amenity',
    'read:hospitality_core.Property',
    'write:hospitality_core.Property',
    'read:hospitality_core.RoomType',
    'write:hospitality_core.RoomType',
    'read:hospitality_core.PropertyAmenity',
    'read:hospitality_core.RoomTypeAmenity',
    'write:hospitality_core.PropertyAmenity',
    'write:hospitality_core.RoomTypeAmenity',
    'write:hospitality_core.ContentChange',
  ],
  idempotent: true,
  agent: true,
  handler: catalogueCommand('assignAmenity', assignAmenityHandler),
})
