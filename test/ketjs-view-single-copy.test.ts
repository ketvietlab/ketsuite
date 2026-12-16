import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { test } from 'node:test'
import { renderToStaticString } from '@faifoapp/ketjs-view'
import { button, emptyState } from '@ketvietlab/ketsuite/ui'

// The suite runs from .build/test, where no package.json sits beside the compiled file; the
// workspace root is the working directory of every run.
const read = (path: string) => JSON.parse(readFileSync(join(process.cwd(), path), 'utf8'))

// faifo-design pins its own ketjs-view. A second copy splits TemplateResult into two
// unrelated types and the build fails, so the install must carry exactly one copy.
// No override is used: faifo-design's own pin has to match the workspace pin.
test('the install carries a single ketjs-view, the one the workspace pins', () => {
  const manifest = read('package.json')
  const pinned = manifest.devDependencies['@faifoapp/ketjs-view']
  assert.equal(manifest.overrides, undefined)

  const { packages } = read('package-lock.json')
  const core = packages['node_modules/@faifoapp/ketjs']
  const adapter = packages['node_modules/@faifoapp/ketjs-postgres']
  assert.equal(core.version, pinned)
  assert.equal(adapter.version, pinned)
  assert.equal(adapter.dependencies['@faifoapp/ketjs'], pinned)
  assert.equal(core.dependencies['@faifoapp/ketjs-view'], pinned)
  assert.equal(packages['node_modules/@faifoapp/ketjs-view'].version, pinned)
  assert.equal(packages['node_modules/faifo-design'].dependencies['@faifoapp/ketjs-view'], pinned)
  for (const name of ['ketjs', 'ketjs-postgres', 'ketjs-view']) {
    const copies = Object.keys(packages).filter((path) =>
      new RegExp(`(?:^|/)node_modules/(?:@[^/]+/)?${name}$`).test(path),
    )
    assert.deepEqual(copies, [`node_modules/@faifoapp/${name}`])
  }
})

test('KetJS, KetSuite and Faifo Design resolve one JSX runtime and compose an SSR view', () => {
  const suite = createRequire(import.meta.url)
  const consumers = ['@faifoapp/ketjs', '@ketvietlab/ketsuite/ui', 'faifo-design']
  for (const specifier of ['@faifoapp/ketjs-view', '@faifoapp/ketjs-view/jsx-runtime']) {
    const renderer = suite.resolve(specifier)
    for (const consumer of consumers) {
      const resolve = createRequire(suite.resolve(consumer)).resolve
      assert.equal(resolve(specifier), renderer, `${consumer} must reach the same ${specifier}`)
    }
  }

  const html = renderToStaticString(
    emptyState('No conversations', 'Start a conversation.', { actions: button({ label: 'New chat' }) }),
  )
  assert.match(html, /No conversations/)
  assert.match(html, /Start a conversation\./)
  assert.match(html, /<button[^>]*>.*New chat.*<\/button>/s)
})
