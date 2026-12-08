import { defineFn } from '@ketvietlab/ketjs'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { AUTHORIZATION_READ_EFFECTS } from '../../user/authorization.ts'
import { suppliersFunctions } from './suppliers.ts'
import { importSupplierPrices, ImportRefused, supplierImportPlan } from '../supplier-import.ts'
const input = { data: 'text', fileName: 'text?' } as const
const readEffects = [
  ...AUTHORIZATION_READ_EFFECTS,
  'read:partner.Partner',
  'read:product.Product',
  'read:product.Template',
  'read:purchase.SupplierInfo',
]
export async function previewSupplierImportHandler(ctx: Ctx, args: Row) {
  try {
    const plan = await supplierImportPlan(ctx, args)
    return {
      ok: true,
      valid: plan.errors.length === 0,
      errors: plan.errors,
      rows: plan.cells.map((cells, index) => ({ row: index + 2, cells })),
      revision: plan.revision,
      data: args.data,
      fileName: args.fileName ?? '',
    }
  } catch (error) {
    if (error instanceof ImportRefused) return { ok: false, errors: error.issues }
    throw error
  }
}
export async function importSupplierInfoHandler(ctx: Ctx, args: Row) {
  return importSupplierPrices(ctx, args)
}
export const supplierImportFunctions = {
  previewSupplierImport: defineFn({ input, effects: readEffects, handler: previewSupplierImportHandler }),
  importSupplierInfo: defineFn({
    input: { ...input, expectedRevision: 'text' },
    effects: [
      ...new Set([
        ...readEffects,
        ...suppliersFunctions.saveSupplierInfo!.effects!,
        'read:purchase.SupplierImport',
        'write:purchase.SupplierImport',
        'read:purchase.SupplierImportSequence',
        'write:purchase.SupplierImportSequence',
      ]),
    ],
    idempotent: true,
    handler: importSupplierInfoHandler,
  }),
}
