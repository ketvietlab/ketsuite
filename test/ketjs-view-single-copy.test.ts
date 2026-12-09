import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (path: string) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'))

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
