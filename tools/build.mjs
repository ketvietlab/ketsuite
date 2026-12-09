// Build is the only path from authored TypeScript/TSX to executable code.
//
// TypeScript emits the complete workspace to .build so tests and local apps run
// JavaScript. Package artifacts are then copied to each package's dist directory,
// which is the only target exposed by package.json at runtime.

import {
  cpSync,
  lstatSync,
  symlinkSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { dirname, extname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildArtifactsExist } from './build-artifacts.mjs'
import { buildBackendClients } from './build-backend-client.mjs'
import { buildDesignSystemMermaid } from './build-design-system-mermaid.mjs'
import { BACKEND_MERMAID_DIR, buildBackendMermaid } from './build-backend-mermaid.mjs'
import { buildChartClient } from './build-chart-client.mjs'
import { buildKetspecClient } from './build-ketspec-client.mjs'
import { buildFlowClient } from './build-flow-client.mjs'
import { buildWebsiteClient } from './build-website-client.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const BUILD = join(ROOT, '.build')
const TYPES = join(ROOT, '.types')
const PACKAGES = join(ROOT, 'packages')
const LOCK = join(ROOT, '.ket-build.lock')
const FINGERPRINT = '.ket-build-fingerprint'
const packageNames = readdirSync(PACKAGES, { withFileTypes: true })
  .filter(
    (entry) =>
      entry.isDirectory() &&
      existsSync(join(PACKAGES, entry.name, 'package.json')) &&
      (existsSync(join(PACKAGES, entry.name, 'src')) || existsSync(join(PACKAGES, entry.name, 'client'))),
  )
  .map((entry) => entry.name)

const tsc = join(ROOT, 'node_modules', '.bin', 'tsc')

// Tests exercise faifo-design modules its exports do not name (grid model,
// picker placement, demo configs). package.json "imports" maps #faifo-design/* to
// this link: Node refuses an imports target inside node_modules, and the link
// keeps one module instance with the public entry points (Node follows it).
const FAIFO_DESIGN_LINK = join(ROOT, '.faifo-design-dist')
function linkFaifoDesignDist() {
  const target = join('node_modules', 'faifo-design', 'dist')
  if (!existsSync(join(ROOT, target, 'index.js')))
    throw new Error('faifo-design is not installed; run npm ci')
  try {
    if (lstatSync(FAIFO_DESIGN_LINK).isSymbolicLink()) return
    throw new Error(`${FAIFO_DESIGN_LINK} exists and is not the faifo-design link`)
  } catch (error) {
    if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error
  }
  symlinkSync(target, FAIFO_DESIGN_LINK, 'dir')
}
const codeExtension = new Set(['.ts', '.tsx', '.mts', '.cts'])
const buildInputs = new Set([
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.mjs',
  '.json',
  '.css',
  '.ktl',
  '.tmpl',
  '.png',
  '.svg',
  '.woff2',
  '.txt',
])

/** @param {number} milliseconds */
const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))

/** @param {number} pid */
const processExists = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

const acquireLock = async () => {
  const started = Date.now()
  while (true) {
    try {
      mkdirSync(LOCK)
      writeFileSync(join(LOCK, 'owner'), String(process.pid))
      return
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST') throw error
      let owner = 0
      try {
        owner = Number(readFileSync(join(LOCK, 'owner'), 'utf8'))
      } catch {
        // mkdir and owner creation are separate filesystem operations. Another
        // builder may observe the directory in that tiny interval.
        await delay(20)
        continue
      }
      if (!Number.isInteger(owner) || !processExists(owner)) {
        rmSync(LOCK, { recursive: true, force: true })
        continue
      }
      if (Date.now() - started > 120_000) throw new Error(`timed out waiting for build process ${owner}`)
      await delay(100)
    }
  }
}

const sourceFingerprint = () => {
  const hash = createHash('sha256')
  const roots = ['packages', 'apps', 'examples', 'test', 'tools', 'bench']
  const files = [
    'ket.workspace.ts',
    'package.json',
    'package-lock.json',
    'tsconfig.base.json',
    'tsconfig.build.json',
    'tsconfig.types.json',
  ]
  /** @param {string} dir */
  const visit = (dir) => {
    for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (entry.name !== 'dist') visit(path)
      } else if (buildInputs.has(extname(entry.name))) {
        files.push(path)
      }
    }
  }
  for (const root of roots) visit(root)
  for (const file of files.sort()) {
    hash.update(file)
    hash.update('\0')
    hash.update(readFileSync(join(ROOT, file)))
    hash.update('\0')
  }
  return hash.digest('hex')
}

/**
 * @param {string} source
 * @param {string[]} destinations
 */
function copyAssets(source, destinations) {
  if (!existsSync(source)) return
  /** @param {string} dir */
  const visit = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const from = join(dir, entry.name)
      if (entry.isDirectory()) {
        visit(from)
        continue
      }
      if (codeExtension.has(extname(entry.name)) && !entry.name.endsWith('.d.mts')) continue
      const suffix = relative(source, from)
      for (const destination of destinations) {
        const to = join(destination, suffix)
        mkdirSync(dirname(to), { recursive: true })
        cpSync(from, to)
      }
    }
  }
  visit(source)
}

await acquireLock()
try {
  linkFaifoDesignDist()
  // Regenerated before the fingerprint hash runs, so the bundle it produces is
  // itself part of what the fingerprint covers — a fresh checkout and a
  // no-op rebuild both land on a self-consistent state.
  await buildBackendClients()
  await buildChartClient()
  await buildBackendMermaid()
  await buildFlowClient()
  await buildWebsiteClient()
  await buildDesignSystemMermaid()
  await buildKetspecClient()
  const fingerprint = sourceFingerprint()
  const current = existsSync(join(BUILD, FINGERPRINT)) ? readFileSync(join(BUILD, FINGERPRINT), 'utf8') : null
  if (current === fingerprint && buildArtifactsExist(ROOT, packageNames)) {
    console.log('build artifacts already match this source revision')
  } else {
    const stage = join(ROOT, `.ket-build-stage-${process.pid}`)
    const stageBuild = join(stage, 'build')
    const stageTypes = join(stage, 'types')
    const stageDist = join(stage, 'dist')
    rmSync(stage, { recursive: true, force: true })
    mkdirSync(stage, { recursive: true })
    try {
      for (const [project, outDir] of [
        ['tsconfig.build.json', stageBuild],
        ['tsconfig.types.json', stageTypes],
      ]) {
        const result = spawnSync(tsc, ['-p', project, '--outDir', outDir], {
          cwd: ROOT,
          stdio: 'inherit',
        })
        if (result.error) throw result.error
        if (result.status !== 0) throw new Error(`TypeScript build failed for ${project}`)
      }

      for (const name of packageNames) {
        const emitted = join(stageBuild, 'packages', name, 'src')
        const dist = join(stageDist, name)
        const legacyClient = join(PACKAGES, name, 'client')
        if (name === 'website-client') {
          // Website Studio is typed source, unlike the legacy Flow client.
          const compiled = join(stageBuild, 'packages', name)
          const declarations = join(stageTypes, name)
          cpSync(compiled, dist, { recursive: true })
          cpSync(declarations, dist, { recursive: true })
          copyAssets(legacyClient, [join(compiled, 'client'), join(dist, 'client')])
          continue
        }
        if (existsSync(legacyClient)) {
          // Imported Flow application: syntax checked JS, with no source compilation.
          const check = spawnSync(process.execPath, [join(ROOT, 'tools/check-flow-client.mjs')], {
            cwd: ROOT,
            stdio: 'inherit',
          })
          if (check.error) throw check.error
          if (check.status !== 0) throw new Error('Flow client syntax check failed')
          mkdirSync(emitted, { recursive: true })
          mkdirSync(dist, { recursive: true })
          copyAssets(legacyClient, [emitted, dist])
          continue
        }
        if (!existsSync(emitted)) throw new Error(`TypeScript emitted no package artifact for ${name}`)
        cpSync(emitted, dist, { recursive: true })
        const declarations = join(stageTypes, name, 'src')
        if (!existsSync(declarations)) throw new Error(`TypeScript emitted no declarations for ${name}`)
        cpSync(declarations, dist, { recursive: true })
        copyAssets(join(PACKAGES, name, 'src'), [emitted, dist])
        // Generated Mermaid is kept out of TypeScript (declarations and maps for 100 minified chunks)
        // and goes out as it was bundled.
        if (name === 'ketsuite' && existsSync(BACKEND_MERMAID_DIR)) {
          const relativeDir = relative(join(PACKAGES, name, 'src'), BACKEND_MERMAID_DIR)
          for (const destination of [emitted, dist])
            cpSync(BACKEND_MERMAID_DIR, join(destination, relativeDir), { recursive: true })
        }
      }
      writeFileSync(join(stageBuild, FINGERPRINT), fingerprint)

      // Only a complete staged build may replace the current good artifacts.
      // The lock makes this short commit section exclusive across processes.
      rmSync(BUILD, { recursive: true, force: true })
      rmSync(TYPES, { recursive: true, force: true })
      cpSync(stageBuild, BUILD, { recursive: true })
      cpSync(stageTypes, TYPES, { recursive: true })
      for (const name of packageNames) {
        const dist = join(PACKAGES, name, 'dist')
        rmSync(dist, { recursive: true, force: true })
        cpSync(join(stageDist, name), dist, { recursive: true })
      }

      for (const name of ['ketsuite']) {
        const cli = join(PACKAGES, name, 'dist', 'cli.js')
        if (existsSync(cli)) chmodSync(cli, 0o755)
      }
      console.log(`built ${packageNames.length} packages and workspace runtime into .build`)
    } finally {
      rmSync(stage, { recursive: true, force: true })
    }
  }
} finally {
  rmSync(LOCK, { recursive: true, force: true })
}
