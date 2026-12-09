import assert from 'node:assert/strict'
import { test } from 'node:test'
import { baseline } from './fixtures/product/function-contracts.ts'
import * as registry from '../packages/ketsuite/src/modules/product/functions/index.ts'
import product from '../packages/ketsuite/src/modules/product/index.ts'
import { permissions } from '../packages/ketsuite/src/permission-catalogue/product.ts'
import { templatesFunctions } from '../packages/ketsuite/src/modules/product/template/functions.ts'
import { variantsFunctions } from '../packages/ketsuite/src/modules/product/variant/functions.ts'
import { attributesFunctions } from '../packages/ketsuite/src/modules/product/attribute/functions.ts'
import { packagingFunctions } from '../packages/ketsuite/src/modules/product/packaging/functions.ts'
import { classificationFunctions } from '../packages/ketsuite/src/modules/product/category/classification.ts'
import { costsFunctions } from '../packages/ketsuite/src/modules/product/record/cost-functions.ts'
import { comboFunctions } from '../packages/ketsuite/src/modules/product/combo/functions.ts'
import { tagFunctions } from '../packages/ketsuite/src/modules/product/tag/functions.ts'
import { categoryRecordFunctions } from '../packages/ketsuite/src/modules/product/category/record-functions.ts'
import { lifecycleFunctions } from '../packages/ketsuite/src/modules/product/record/lifecycle-functions.ts'

test('product registry matches the declared descriptors and permission assignments', () => {
  const contract = Object.fromEntries(
    Object.entries(registry.functions).map(([key, { handler: _handler, ...spec }]) => [key, spec]),
  )
  assert.deepEqual(JSON.parse(JSON.stringify({ contract, permissions })), baseline)
  assert.equal(product.functions, registry.functions)
  for (const group of [
    templatesFunctions,
    variantsFunctions,
    attributesFunctions,
    packagingFunctions,
    classificationFunctions,
    costsFunctions,
    lifecycleFunctions,
    categoryRecordFunctions,
    tagFunctions,
    comboFunctions,
  ])
    for (const [key, spec] of Object.entries(group))
      assert.equal(spec.handler.name, `${key}Handler`, `${key} has a named use-case handler`)
})

test('product registry rejects a duplicate before the later descriptor overwrites its owner', () => {
  const first = { saveTemplate: registry.functions.saveTemplate! }
  const second = { saveTemplate: registry.functions.saveVariant! }
  assert.throws(
    () => registry.assembleProductFunctions([first, second]),
    /Duplicate product function: saveTemplate/,
  )
  assert.equal(registry.assembleProductFunctions([first]).saveTemplate, first.saveTemplate)
})

test('product transactional consumers keep the original module exports and factory contract', () => {
  const { handler, ...transactional } = registry.saveTemplateFunction({ inTransaction: true })
  assert.equal(handler.name, 'saveTemplateHandler')
  assert.deepEqual(JSON.parse(JSON.stringify(transactional)), baseline.contract.saveTemplate)
})
