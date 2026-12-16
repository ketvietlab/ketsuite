import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

// The zero-dependency audit keeps ketsuite on public entries only. Faifo Design comes
// from npm, so its named public subpaths (`faifo-design/icons`) are an explicit list
// checked against the `exports` of the installed package, not against a sibling.

const authored = import.meta.url.endsWith('.ts')
const root = fileURLToPath(new URL(authored ? '../' : '../../', import.meta.url))
const audit = fileURLToPath(
  new URL(authored ? '../tools/zero-dep-audit.ts' : '../tools/zero-dep-audit.js', import.meta.url),
)
const manifest = JSON.parse(readFileSync(join(root, 'packages/ketsuite/package.json'), 'utf8'))

function check(source: string, faifoDesignExports: Record<string, unknown>) {
  const workspace = mkdtempSync(join(tmpdir(), 'zero-dep-audit-public-subpaths-'))
  try {
    writeFileSync(join(workspace, 'package.json'), JSON.stringify({ private: true }))
    for (const name of ['ketspec', 'ketsuite', 'flow-client', 'flow-ui']) {
      const dir = join(workspace, 'packages', name)
      mkdirSync(join(dir, 'src'), { recursive: true })
      writeFileSync(join(dir, 'package.json'), JSON.stringify(name === 'ketsuite' ? manifest : {}))
    }
    const installed = join(workspace, 'node_modules', 'faifo-design')
    mkdirSync(installed, { recursive: true })
    writeFileSync(
      join(installed, 'package.json'),
      JSON.stringify({ name: 'faifo-design', exports: faifoDesignExports }),
    )
    writeFileSync(join(workspace, 'packages/ketsuite/src/consumer.ts'), source)
    return spawnSync(process.execPath, [audit], { cwd: workspace, encoding: 'utf8' })
  } finally {
    rmSync(workspace, { recursive: true, force: true })
  }
}

const exportsWithIcons = { '.': './dist/index.js', './html': './dist/html.js', './icons': './dist/icons.js' }

test('ketsuite may import the listed public entry faifo-design/icons', () => {
  const result = check("import { IconCheck } from 'faifo-design/icons'\n", exportsWithIcons)
  assert.equal(result.status, 0, result.stderr)
})

test('an exported faifo-design subpath outside the list stays refused', () => {
  const result = check("import { html } from 'faifo-design/html'\n", exportsWithIcons)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /must use the public entry "faifo-design" alone/)
})

test('a path inside faifo-design stays refused', () => {
  const result = check("import { IconCheck } from 'faifo-design/dist/icons.js'\n", exportsWithIcons)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /must use the public entry "faifo-design" alone/)
})

test('a listed subpath the installed faifo-design does not export is refused', () => {
  const result = check("import { IconCheck } from 'faifo-design/icons'\n", { '.': './dist/index.js' })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /the installed faifo-design does not export that entry/)
})
