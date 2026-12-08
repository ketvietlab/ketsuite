import type { FnSpec } from '@ketvietlab/ketjs'
import { reachedModules, type WrappedModule } from '../../account/module-reach.ts'
import { saveProductRecord, type ProductRecordSaveExtension } from './save.ts'

export type { ProductRecordSaveExtension }

/** The extensions a wrapped save already carries, so a second wrap adds to them. */
const carried = new WeakMap<FnSpec, readonly ProductRecordSaveExtension[]>()

/**
 * The product module with "Save changes" (`product.saveRecord`) writing more fields of other
 * modules: each extension's input is accepted beside the page's own, written in the save's single
 * transaction after the template (under the revision it stamps), and a refusal from it leaves
 * nothing of the save written. Other callers of the save (imports, bulk edits) are unchanged.
 * Modules the extensions' effects reach become optional to the product module.
 */
export function productWithRecordSave<M extends WrappedModule>(
  module: M,
  ...extensions: ProductRecordSaveExtension[]
): M {
  const spec = module.functions.saveRecord
  if (!spec) throw new Error('productWithRecordSave: no function saveRecord')
  for (const extension of extensions)
    if (Object.hasOwn(spec.input ?? {}, extension.field))
      throw new Error(`productWithRecordSave: field ${extension.field} is already taken`)
  const all = [...(carried.get(spec) ?? []), ...extensions]
  const saveRecord: FnSpec = {
    ...spec,
    input: { ...spec.input, ...Object.fromEntries(extensions.map((e) => [e.field, e.type])) },
    effects: [...new Set([...(spec.effects ?? []), ...extensions.flatMap((e) => e.effects)])],
    handler: (ctx, args) => saveProductRecord(ctx, args as Record<string, unknown>, { extensions: all }),
  }
  carried.set(saveRecord, all)
  return {
    ...module,
    functions: { ...module.functions, saveRecord },
    optional: reachedModules(module, [saveRecord]),
  }
}
