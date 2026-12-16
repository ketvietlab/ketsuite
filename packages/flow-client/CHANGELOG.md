# Changelog

## 0.2.0-rc.1

- Requires KetJS 1.1.0-rc.5: `@faifoapp/ketjs` and `@faifoapp/ketjs-view` are pinned to `1.1.0-rc.5`. KetJS rc.5 changes no API.
- KetJS 1.1.0-rc.5 serves `/_ket/asset`, `/_ket/view` and `/_ket/chunk` compressed with brotli or gzip and `Vary: Accept-Encoding`. A proxy in front of KetSuite must pass `Accept-Encoding` through and must not compress these responses again.
- KetSuite bundles its browser clients with its own esbuild scripts, so the package ships no `ket-chunk-<hash>.mjs` files. Everything the build writes stays under `dist`, which the package publishes.
- Internal KetSuite packages are pinned to `0.2.0-rc.1`.
- Requires Faifo Design 0.7.1, which uses the same KetJS View `1.1.0-rc.5`, so an install holds one renderer.
- Icons are passed to Faifo Design as data from `faifo-design/icons` (`icon={iconPlus}`), never by name. Faifo Design 0.7 draws a name only once it is registered, and KetSuite registers none, so a bundle carries only the icons it draws. A host that passes names to Faifo Design components must import those icons or register them itself.

## 0.2.0-rc.0

- Requires KetJS 1.1.0-rc.4 and Node.js 24.x (24.24.0 or later) or Node.js 26.15.0 or later.
