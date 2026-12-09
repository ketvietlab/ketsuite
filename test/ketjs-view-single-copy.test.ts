import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

// The suite runs from .build/test, where no package.json sits beside the compiled file; the
// workspace root is the working directory of every run.
const read = (path: string) => JSON.parse(readFileSync(join(process.cwd(), path), 'utf8'))

// faifo-design pins its own ketjs-view. A second copy splits TemplateResult into two
// unrelated types and the build fails, so the install must carry exactly one copy.
// No override is used: faifo-design's own pin has to match the workspace pin.
test('the install carries a single ketjs-view, the one the workspace pins', () => {
  const manifest = read('package.json')
  const pinned = manifest.devDependencies['@ketvietlab/ketjs-view']
  assert.equal(manifest.overrides, undefined)

  const { packages } = read('package-lock.json')
  assert.equal(packages['node_modules/@ketvietlab/ketjs-view'].version, pinned)
  assert.equal(packages['node_modules/faifo-design'].dependencies['@ketvietlab/ketjs-view'], pinned)
  const copies = Object.keys(packages).filter((path) => path.endsWith('node_modules/@ketvietlab/ketjs-view'))
  assert.deepEqual(copies, ['node_modules/@ketvietlab/ketjs-view'])
})
