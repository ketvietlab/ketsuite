import { bulkEditFunctions } from '../bulk/functions.ts'
// Assemble the product capabilities without allowing a later group to hide an earlier key.
import type { FnSpec } from '@ketvietlab/ketjs'
import { importExportFunctions } from '../import/export-functions.ts'
import { importFunctions } from '../import/functions.ts'
import { comboFunctions } from '../combo/functions.ts'
import { tagFunctions } from '../tag/functions.ts'
import { templatesFunctions } from '../template/functions.ts'
import { variantsFunctions } from '../variant/functions.ts'
import { attributesFunctions } from '../attribute/functions.ts'
import { packagingFunctions } from '../packaging/functions.ts'
import { packagingGridFunctions } from '../packaging/grid-functions.ts'
import { classificationFunctions } from '../category/classification.ts'
import { costsFunctions } from '../record/cost-functions.ts'
import { recordFunctions } from '../record/functions.ts'
import { lifecycleFunctions } from '../record/lifecycle-functions.ts'
import { categoryRecordFunctions } from '../category/record-functions.ts'
import { productModalContextFunctions } from '../template/context.ts'
import { attributeModalContextFunctions } from '../attribute/context.ts'
import { variantSetupFunctions } from '../variant/setup.ts'
import { attributeDraftFunctions } from '../attribute/draft.ts'
import { configureAttributesFunctions } from '../attribute/configure.ts'
import { duplicateTemplateFunctions } from '../template/duplicate.ts'

export function assembleProductFunctions(groups: readonly Record<string, FnSpec>[]): Record<string, FnSpec> {
  const functions: Record<string, FnSpec> = {}
  for (const group of groups)
    for (const [key, spec] of Object.entries(group)) {
      if (Object.hasOwn(functions, key)) throw new Error(`Duplicate product function: ${key}`)
      functions[key] = spec
    }
  return functions
}

export const functions = assembleProductFunctions([
  bulkEditFunctions,
  importFunctions,
  importExportFunctions,
  templatesFunctions,
  tagFunctions,
  comboFunctions,
  variantsFunctions,
  attributesFunctions,
  packagingFunctions,
  packagingGridFunctions,
  classificationFunctions,
  categoryRecordFunctions,
  costsFunctions,
  recordFunctions,
  lifecycleFunctions,
  productModalContextFunctions,
  attributeModalContextFunctions,
  variantSetupFunctions,
  attributeDraftFunctions,
  configureAttributesFunctions,
  duplicateTemplateFunctions,
])

export { saveTemplateFunction } from '../template/functions.ts'
export { describeVariants } from '../variant/functions.ts'
export { attributeLinesOf } from '../attribute/functions.ts'
