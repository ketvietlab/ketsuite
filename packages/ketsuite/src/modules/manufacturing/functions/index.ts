import type { FnSpec } from '@ketvietlab/ketjs'
import { qualityTemplateFunctions } from '../quality.ts'
import { bomFunctions } from './bom.ts'
import { workCenterFunctions } from './work-centers.ts'
import { productionFunctions } from './production.ts'
import { workOrderFunctions } from './work-orders.ts'
import { costFunctions } from './cost.ts'
import { qualityFunctions } from './quality.ts'
import { traceFunctions } from './trace.ts'
import { makeToOrderFunctions } from './make-to-order.ts'
import { recordingFunctions } from './recording.ts'
export { OPERATOR_LEVEL } from './shared.ts'

export const functions: Record<string, FnSpec> = {}
for (const group of [
  qualityTemplateFunctions,
  bomFunctions,
  workCenterFunctions,
  productionFunctions,
  workOrderFunctions,
  costFunctions,
  qualityFunctions,
  traceFunctions,
  makeToOrderFunctions,
  recordingFunctions,
]) {
  for (const [key, spec] of Object.entries(group)) {
    if (functions[key]) throw new Error(`Duplicate manufacturing function: ${key}`)
    functions[key] = spec
  }
}
