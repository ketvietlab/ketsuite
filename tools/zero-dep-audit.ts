// The dependency rules, enforced per package.
//
// Splitting into a monorepo turned the fence from a rule into a shape: the
// Postgres driver is not "allowed in one file" any more, it lives in the one
// package that declares it, and every other package is structurally incapable of
// reaching it. This checks that the shape is still what it claims to be.
//
// It also enforces the rule that keeps the framework honest: KetSuite may only use
// the public entry point, the same one a third-party module has. If the suite needs
// a deep import, so does everyone else — and it should be exported, not smuggled.

import { existsSync, readFileSync } from 'node:fs'
import { glob } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

type Pkg = {
  name?: string
  private?: boolean
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  peerDependenciesMeta?: Record<string, { optional?: boolean }>
}

type Rule = {
  /** Packages this one may depend on and import. */
  allow: string[]
  /** External packages it may declare as an optional peer, and import. */
  optionalPeers?: string[]
  /** Only the package's own entry point may be imported, never a path inside it. */
  publicOnly?: boolean
  /** Siblings whose `exports` subpaths are each a public entry, so `publicOnly` accepts
   * a subpath the sibling declares and still refuses one it does not. */
  exportedSubpaths?: string[]
  /** Subpaths of an installed (npm) package that are each a named public entry, written
   * as the full specifier (`faifo-design/icons`). `publicOnly` accepts one only while the
   * installed package's `exports` still declares it, and refuses every subpath not listed. */
  publicSubpaths?: string[]
  /** Also scan .mjs sources: set for packages authored in JavaScript with JSDoc types. */
  sourceDirectory?: string
  javascript?: boolean
}

const RULES: Record<string, Rule> = {
  // Spec renders with the design system's components and binds its runtime
  // (`faifo-design/runtime`) in the browser bundle.
  ketspec: { allow: ['faifo-design', '@faifoapp/ketjs-view'] },
  // yjs, chart.js and ioredis are the accepted breaches of ketsuite's own
  // allowance, mirroring how ketjs-postgres is the framework's one accepted
  // breach of rule 1: named, narrow exceptions rather than an open door. yjs
  // backs the Flow collaborative editor's CRDT merge, in the browser bundle
  // and on the server that flattens the document; chart.js draws the
  // analytical screens, in the browser bundle only; ioredis backs
  // `cache.ts`'s shared cache when `REDIS_URL` is set, on the server only —
  // unset, it is installed but never connected to, and ketsuite behaves
  // exactly as it did before this entry existed. None of the three is ever
  // reached by ketjs/ketjs-view — so the framework core stays untouched, and
  // a deployment that installs the framework alone still installs nothing
  // else.
  //
  // sharp is the fourth: storage's rendition job resizes uploaded images to WebP
  // through it, on the worker only — Node ships no image codec, and a hand-written
  // JPEG decoder is not a fence worth keeping. Since 0.33 it installs prebuilt
  // libvips from npm (@img/*) with no install script or source build; the lockfile
  // records every platform's package, so a Linux image installs from a macOS lock.
  //
  // marked is the fifth: a screen's Help is Markdown, and the design system's
  // MarkdownContent takes its tokens from a lexer the host supplies rather than
  // parsing itself. The CRM sales routes lex their Help with it on the server
  // only; it has no dependencies of its own and never reaches a browser bundle.
  //
  // One entry point, like everything else here: nothing imports a path inside
  // them. For chart.js that also decides the bundle — `chart.js/auto` would
  // register every controller ever written, while the root entry makes each
  // screen register the two or three it actually draws.
  ketsuite: {
    allow: [
      'faifo-design',
      '@faifoapp/ketjs',
      '@faifoapp/ketjs-view',
      // Native Website Studio uses the browser-safe public SSR frame contract.
      // publicOnly below still rejects private client implementation imports.
      '@ketvietlab/website-client',
      'chart.js',
      'marked',
      'sharp',
      'yjs',
      'ioredis',
      // Native Flow: the suite serves the Flow workspace and runs its Core on the
      // server, so it reaches the client's declared entry points and the kit.
      '@ketvietlab/flow-client',
      '@ketvietlab/flow-ui',
    ],
    publicOnly: true,
    exportedSubpaths: ['@ketvietlab/flow-client'],
    // Faifo Design publishes its icons as their own entry so each icon is a separate
    // export and a screen bundles only the icons it draws (faifo-design 0.7.0, "Icons
    // are imported one by one"). The root entry would pull the whole set back in.
    publicSubpaths: ['faifo-design/icons'],
  },
  // Flow's component kit sits below the suite: the view runtime, the translator
  // and the design tokens it styles with. It never reaches back into the suite.
  // The live document editor is the host's, which names its module through
  // `setFlowLiveDocEditor`. Written as .mjs with JSDoc types, so its .mjs
  // sources are scanned.
  'flow-client': {
    allow: ['faifo-design', '@ketvietlab/flow-ui', '@faifoapp/ketjs', '@faifoapp/ketjs-view'],
    javascript: true,
    sourceDirectory: 'client',
  },
  'flow-ui': {
    allow: ['faifo-design', '@faifoapp/ketjs', '@faifoapp/ketjs-view'],
    javascript: true,
  },
}
const ALLOWED_DEV = new Set(['typescript', 'tsx', '@types/node', '@biomejs/biome', 'postgres', 'esbuild'])

const problems: string[] = []

/** The `exports` of `target` as Node would install it for `dir`: the nearest
 * `node_modules/<target>/package.json` walking up from the package. */
function installedExports(dir: string, target: string): Record<string, unknown> | null {
  for (let at = resolve(dir); ; at = dirname(at)) {
    const file = join(at, 'node_modules', target, 'package.json')
    if (existsSync(file)) {
      const pkg = JSON.parse(readFileSync(file, 'utf8')) as { exports?: Record<string, unknown> }
      return pkg.exports ?? {}
    }
    if (dirname(at) === at) return null
  }
}
const IMPORT_RE =
  /(?:^|\n)\s*(?:import|export)\s+(?:type\s+)?(?:[^'"\n]*?\s+from\s+)?['"]([^'"]+)['"]|\brequire\(\s*['"]([^'"]+)['"]\s*\)|\bimport\(\s*['"]([^'"]+)['"]\s*\)/g

const root = JSON.parse(readFileSync('package.json', 'utf8')) as Pkg
if (!root.private) problems.push('the workspace root must be private so it is never published')
if (Object.keys(root.dependencies ?? {}).length)
  problems.push(`the workspace root declares dependencies: ${Object.keys(root.dependencies!).join(', ')}`)

const summary: string[] = []

for (const [name, rule] of Object.entries(RULES)) {
  const dir = `packages/${name}`
  const pkg = JSON.parse(readFileSync(`${dir}/package.json`, 'utf8')) as Pkg

  const deps = Object.keys(pkg.dependencies ?? {})
  for (const d of deps)
    if (!rule.allow.includes(d))
      problems.push(
        `${name}: depends on "${d}", which is outside its allowance (${rule.allow.join(', ') || 'nothing'})`,
      )

  const stillOptional = Object.keys(pkg.optionalDependencies ?? {})
  if (stillOptional.length)
    problems.push(
      `${name}: optionalDependencies are installed by npm anyway — use peerDependenciesMeta.optional (${stillOptional.join(', ')})`,
    )

  const peers = Object.keys(pkg.peerDependencies ?? {})
  for (const p of peers) {
    if (!(rule.optionalPeers ?? []).includes(p))
      problems.push(
        `${name}: declares peer "${p}", which only ${
          Object.entries(RULES)
            .filter(([, r]) => r.optionalPeers?.includes(p))
            .map(([n]) => n)
            .join('/') || 'no package'
        } may`,
      )
    if (!pkg.peerDependenciesMeta?.[p]?.optional)
      problems.push(`${name}: peer "${p}" is not optional, so npm installs it for every consumer`)
  }
  for (const d of Object.keys(pkg.devDependencies ?? {})) {
    if (!ALLOWED_DEV.has(d)) problems.push(`${name}: devDependency "${d}" is outside the allowed set`)
  }

  let files = 0
  let external = 0
  const source = `${dir}/${rule.sourceDirectory ?? 'src'}`
  const patterns = [`${source}/**/*.ts`, `${source}/**/*.tsx`]
  if (rule.javascript) patterns.push(`${source}/**/*.mjs`)
  for (const pattern of patterns) {
    for await (const file of glob(pattern)) {
      files++
      const src = readFileSync(file, 'utf8')
      for (const m of src.matchAll(IMPORT_RE)) {
        const spec = (m[1] ?? m[2] ?? m[3]) as string
        if (spec.startsWith('node:') || spec.startsWith('./') || spec.startsWith('../')) continue

        const parts = spec.split('/')
        const target = spec.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] as string)
        // A package naming itself resolves through its own `exports`: not a dependency.
        if (target === pkg.name) continue
        const isSibling = rule.allow.includes(target)
        const isPeer = (rule.optionalPeers ?? []).includes(target)
        if (!isSibling && !isPeer) {
          problems.push(
            `${file} imports "${spec}" — ${name} may only reach ${[...rule.allow, ...(rule.optionalPeers ?? [])].join(', ') || 'node: builtins'}`,
          )
          continue
        }
        if (isSibling && rule.publicOnly && spec !== target && rule.exportedSubpaths?.includes(target)) {
          const sibling = JSON.parse(
            readFileSync(`packages/${target.slice('@ketvietlab/'.length)}/package.json`, 'utf8'),
          ) as Pkg & { exports?: Record<string, unknown> }
          if (!Object.hasOwn(sibling.exports ?? {}, `.${spec.slice(target.length)}`))
            problems.push(`${file} imports "${spec}" — ${target} does not export that entry`)
          else external++
          continue
        }
        if (isSibling && rule.publicOnly && spec !== target && rule.publicSubpaths?.includes(spec)) {
          const exported = installedExports(dir, target)
          if (!exported) problems.push(`${file} imports "${spec}" — ${target} is not installed`)
          else if (!Object.hasOwn(exported, `.${spec.slice(target.length)}`))
            problems.push(`${file} imports "${spec}" — the installed ${target} does not export that entry`)
          else external++
          continue
        }
        if (isSibling && rule.publicOnly && spec !== target) {
          problems.push(
            `${file} imports "${spec}" — ${name} must use the public entry "${target}" alone. If the suite needs it, export it; do not reach past the contract everyone else has.`,
          )
          continue
        }
        external++
      }
      if (/\bnew Function\s*\(/.test(src) || /(?<![\w.])eval\s*\(/.test(src)) {
        problems.push(
          `${file} uses eval/new Function — the theme sandbox argument depends on this staying absent`,
        )
      }
    }
  }
  summary.push(
    `  ${name.padEnd(16)} ${String(files).padStart(2)} files  deps: ${deps.join(', ') || 'none'}${peers.length ? `  optional peer: ${peers.join(', ')}` : ''}  cross-package imports: ${external}`,
  )
}

// The allowances between audited packages run one way, so each publishes after the
// packages it reaches and none waits on a package that waits on it.
const reaches = (from: string, seen: string[]): string[] | null => {
  for (const next of RULES[from]?.allow ?? []) {
    const name = next.startsWith('@ketvietlab/') ? next.slice('@ketvietlab/'.length) : ''
    if (!RULES[name]) continue
    if (seen.includes(name)) return [...seen, name]
    const cycle = reaches(name, [...seen, name])
    if (cycle) return cycle
  }
  return null
}
for (const name of Object.keys(RULES)) {
  const cycle = reaches(name, [name])
  if (cycle?.[0] === name && cycle.at(-1) === name)
    problems.push(`allowances form a cycle: ${cycle.join(' → ')}`)
}

console.log('dependency audit, per package:')
for (const line of summary) console.log(line)
if (problems.length) {
  console.log('')
  for (const p of problems) console.error(`  FAIL  ${p}`)
  process.exit(1)
}
console.log('')
console.log(
  '  ketsuite reaches the framework only through its public entry, exactly as a third-party module would',
)
console.log('  eval / new Function: absent')
