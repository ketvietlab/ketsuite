import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  faifosuitePermissionModuleNames,
  faifosuitePermissionModules,
  faifosuiteRoleTemplates,
  ketsuitePermissionModuleNames,
  ketsuitePermissionModules,
  ketsuiteRoleTemplates,
} from '@ketvietlab/ketsuite'
import { faifosuiteDeployments, ketsuiteDeployments } from '@ketvietlab/ketsuite/deployment'

// docs/rename/faifosuite-plan.md, G1a: @ketvietlab/ketsuite keeps publishing through G6, so the
// exports renamed to faifosuite* keep their old names as aliases of the same values until G8.
test('the published package keeps the ketsuite* export names as aliases of the faifosuite* ones', () => {
  assert.equal(ketsuitePermissionModules, faifosuitePermissionModules)
  assert.equal(ketsuitePermissionModuleNames, faifosuitePermissionModuleNames)
  assert.equal(ketsuiteRoleTemplates, faifosuiteRoleTemplates)
  assert.equal(ketsuiteDeployments, faifosuiteDeployments)
  assert.ok(Object.keys(faifosuiteDeployments).includes('commerce'))
})
