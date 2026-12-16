// Bundle the installed KetJS translator for a browser import map. Do not fork it.
import { build } from 'esbuild'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('../', import.meta.url))
const ket = dirname(fileURLToPath(import.meta.resolve('@faifoapp/ketjs')))
const viewImports = ['@faifoapp/ketjs-view', '@faifoapp/ketjs-view/*']
await build({
  entryPoints: [resolve(ket, 'kernel/i18n.js')],
  outfile: resolve(root, 'demo/vendor/ketjs-i18n.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2023',
})
// Public LiveDoc entry, including its Yjs binding; do not bundle a second view runtime.
await build({
  entryPoints: [fileURLToPath(import.meta.resolve('@ketvietlab/ketsuite/livedoc'))],
  outfile: resolve(root, 'demo/vendor/live-doc.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2023',
  external: viewImports,
})
// Bundle Faifo Design and its browser dependencies for the demo. Keep one KetJS
// renderer for both bundles, and use the same translator through the import map.
await build({
  entryPoints: [resolve(root, 'demo/app.mjs')],
  outfile: resolve(root, 'demo/vendor/app.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2023',
  external: ['@faifoapp/ketjs', ...viewImports],
})
